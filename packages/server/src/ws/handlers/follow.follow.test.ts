import { describe, expect, it } from 'vitest'
import { GROUP_TEXT, type ClientCommand } from 'shared'
import { FEMALE, MALE } from '../../items/flags.js'
import { createFollowHandler } from './follow.js'
import {
  AWAY,
  DETECTS,
  INVISIBLE,
  noticeTo,
  rejected,
  SELF,
  setupFollow,
  type FollowSetupOptions,
  type Person,
} from './follow.testutil.js'

/** group:follow 핸들러 — 스펙 §3.5 0~7단계와 §1.1.2 F2~F10(원본 command4.c:626-718). */

type FollowCommand = Extract<ClientCommand, { type: 'group:follow' }>

const A: Person = { _id: 'a', name: '검객', gender: MALE }
const B: Person = { _id: 'b', name: '도인' }
const C: Person = { _id: 'c', name: '구경꾼' }

function run(options: FollowSetupOptions, command: Partial<FollowCommand> = {}) {
  const h = setupFollow(options)
  const events = h.fire(createFollowHandler, {
    type: 'group:follow',
    target: '검객',
    id: 'g1',
    ...command,
  })
  return { ...h, events }
}

const followed = (previousLeader: string | null, leader: string | null) => [
  { type: 'group:followed', previousLeader, leader },
]

describe('createFollowHandler — 거부', () => {
  it.each<{ name: string; options: FollowSetupOptions; target?: string; message: string }>([
    {
      name: 'F4 방에 없는 이름 // command4.c:652',
      options: { others: [B] },
      message: GROUP_TEXT.followNotHere,
    },
    {
      name: 'F4 다른 방에 있는 사람 // command4.c:649',
      options: { others: [{ ...A, currentRoom: AWAY }] },
      message: GROUP_TEXT.followNotHere,
    },
    {
      name: 'F4 몬스터 이름만 있음 // command4.c:649',
      options: {},
      target: '허준',
      message: GROUP_TEXT.followNotHere,
    },
    {
      name: 'F4 투명 대상 + PDINVI 없음 // creature.c:45',
      options: { others: [{ ...A, ...INVISIBLE }] },
      message: GROUP_TEXT.followNotHere,
    },
    {
      name: 'F5 `나`, 대장 없음 // command4.c:657',
      options: { others: [A] },
      target: '나',
      message: GROUP_TEXT.followSelf,
    },
    {
      name: 'F5 자기 이름, 대장 없음 // command4.c:657',
      options: { others: [A] },
      target: '무한도사',
      message: GROUP_TEXT.followSelf,
    },
    {
      name: 'F5 투명한 본인도 자기 이름으로 지목된다(본인 예외) // command4.c:657',
      options: { self: INVISIBLE, others: [A] },
      target: '무한도사',
      message: GROUP_TEXT.followSelf,
    },
    {
      name: 'F6 남자가 나를 따름 // command4.c:662',
      options: { others: [A], follows: [['a', SELF]] },
      message: GROUP_TEXT.alreadyFollowingYou('그'),
    },
    {
      name: 'F6 여자가 나를 따름 // command4.c:664',
      options: { others: [{ ...A, gender: FEMALE }], follows: [['a', SELF]] },
      message: GROUP_TEXT.alreadyFollowingYou('그녀'),
    },
    {
      name: 'F6 성별 미설정이 나를 따름 // command4.c:664',
      options: { others: [B], follows: [['b', SELF]] },
      target: '도인',
      message: GROUP_TEXT.alreadyFollowingYou('그녀'),
    },
  ])('$name', ({ options, target = '검객', message }) => {
    const h = run(options, { target })

    expect(h.events).toEqual(rejected(message))
    expect(h.sent).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.followRegistry.leaderOf(SELF)).toBeUndefined()
    // F2 command4.c:647 — 거부여도 은신을 한 번 푼다.
    expect(h.releaseStealth.mock.calls).toEqual([[SELF]])
  })

  it('F6 거부는 옛 대장과의 관계를 건드리지 않는다 // command4.c:662-668', () => {
    const h = run({
      others: [A, B],
      follows: [
        [SELF, 'b'],
        ['a', SELF],
      ],
    })

    expect(h.events).toEqual(rejected(GROUP_TEXT.alreadyFollowingYou('그')))
    expect(h.followRegistry.leaderOf(SELF)).toBe('b')
    expect(h.sent).toEqual([])
  })

  it('id가 없으면 correlationId 없이 거부한다', () => {
    const h = setupFollow()
    const events = h.fire(createFollowHandler, { type: 'group:follow', target: '검객' })

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: GROUP_TEXT.followNotHere },
    ])
  })
})

describe('createFollowHandler — 대상 해석', () => {
  it('은신 해제가 대상 해석보다 먼저다 // command4.c:647', () => {
    expect(run({ others: [A] }).steps).toEqual([`release:${SELF}`, 'resolve'])
  })

  it('`나`는 서수를 무시하고 이름 해석을 거치지 않는다 // command4.c:648', () => {
    const h = run({ others: [A] }, { target: '나', ordinal: 2 })

    expect(h.events).toEqual(rejected(GROUP_TEXT.followSelf))
    expect(h.steps).toEqual([`release:${SELF}`])
  })

  it('서수 2는 두 번째로 맞는 사람이다 // command4.c:650', () => {
    const others = [
      { _id: 'x', name: '검객가' },
      { _id: 'y', name: '검객나' },
    ]
    const h = run({ others }, { ordinal: 2 })

    expect(h.events).toEqual(followed(null, '검객나'))
    expect(h.followRegistry.leaderOf(SELF)).toBe('y')
  })

  it('서수 99는 못 찾는다', () => {
    expect(run({ others: [A] }, { ordinal: 99 }).events).toEqual(rejected(GROUP_TEXT.followNotHere))
  })
})

describe('createFollowHandler — 따르기', () => {
  it('F9·F10 목록 맨 앞에 오고 대장·방 순서로 알린다 // command4.c:694-714', () => {
    const h = run({ others: [A, B, C], follows: [['b', 'a']] })

    expect(h.events).toEqual(followed(null, '검객'))
    expect(h.followRegistry.followersOf('a')).toEqual([SELF, 'b'])
    const observed = {
      kind: 'followObserved' as const,
      follower: '무한도사',
      leader: '검객',
    }
    expect(h.sent).toEqual([
      noticeTo('a', { kind: 'followStarted', name: '무한도사' }),
      noticeTo('b', observed),
      noticeTo('c', observed),
    ])
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('F7 갈아타면 옛 대장에게 먼저 알린다 // command4.c:668-689', () => {
    const h = run({ others: [A, { ...B, currentRoom: AWAY }], follows: [[SELF, 'b']] })

    expect(h.events).toEqual(followed('도인', '검객'))
    expect(h.followRegistry.followersOf('b')).toEqual([])
    expect(h.followRegistry.leaderOf(SELF)).toBe('a')
    expect(h.sent).toEqual([
      noticeTo('b', { kind: 'followerSwitched', name: '무한도사' }),
      noticeTo('a', { kind: 'followStarted', name: '무한도사' }),
    ])
  })

  it('같은 대장을 다시 따르면 해제하고 맨 앞에 다시 등록한다 // command4.c:668-714', () => {
    const h = run({
      others: [A, { ...B, currentRoom: AWAY }],
      follows: [
        [SELF, 'a'],
        ['b', 'a'],
      ],
    })

    expect(h.events).toEqual(followed('검객', '검객'))
    expect(h.followRegistry.followersOf('a')).toEqual([SELF, 'b'])
    expect(h.sent).toEqual([
      noticeTo('a', { kind: 'followerSwitched', name: '무한도사' }),
      noticeTo('a', { kind: 'followStarted', name: '무한도사' }),
    ])
  })

  it('F7·F8 `나`는 대장이 있으면 해제만 한다 // command4.c:691', () => {
    const h = run({ others: [A, C], follows: [[SELF, 'a']] }, { target: '나' })

    expect(h.events).toEqual(followed('검객', null))
    expect(h.followRegistry.leaderOf(SELF)).toBeUndefined()
    expect(h.sent).toEqual([noticeTo('a', { kind: 'followerSwitched', name: '무한도사' })])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('F7·F8 투명한 본인이 자기 이름을 지목해도 해제만 한다 // command4.c:691', () => {
    const options = { self: INVISIBLE, others: [A], follows: [[SELF, 'a']] as const }
    const h = run(options, { target: '무한도사' })

    expect(h.events).toEqual(followed('검객', null))
    expect(h.followRegistry.leaderOf(SELF)).toBeUndefined()
  })

  it('대상이 다른 사람을 따르고 있어도 된다(사슬)', () => {
    const h = run({ others: [A, B], follows: [['a', 'b']] })

    expect(h.followRegistry.leaderOf(SELF)).toBe('a')
    expect(h.followRegistry.leaderOf('a')).toBe('b')
  })
})

describe('createFollowHandler — 투명·DM 투명', () => {
  it('본인이 PDMINV면 관계만 바뀌고 옛 대장·대장·방에 알리지 않는다 // command4.c:686·710', () => {
    const h = run({ self: { dmInvisible: true }, others: [A, B, C], follows: [[SELF, 'b']] })

    expect(h.events).toEqual(followed('도인', '검객'))
    expect(h.followRegistry.leaderOf(SELF)).toBe('a')
    expect(h.sent).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('본인이 투명하면 감지하지 못하는 수신자에게만 이름을 가린다', () => {
    const seer = { _id: 's', name: '감지자', ...DETECTS }
    const h = run({
      self: INVISIBLE,
      others: [A, { ...B, currentRoom: AWAY }, C, seer],
      follows: [[SELF, 'b']],
    })

    expect(h.sent).toEqual([
      noticeTo('b', { kind: 'followerSwitched', name: null }),
      noticeTo('a', { kind: 'followStarted', name: null }),
      noticeTo('c', { kind: 'followObserved', follower: null, leader: '검객' }),
      noticeTo('s', { kind: 'followObserved', follower: '무한도사', leader: '검객' }),
    ])
  })

  it('본인이 감지하면 투명한 대장을 따르고, 방 통지의 대장은 관찰자마다 가린다', () => {
    const seer = { _id: 's', name: '감지자', ...DETECTS }
    const h = run({ self: DETECTS, others: [{ ...A, ...INVISIBLE }, C, seer] })

    expect(h.events).toEqual(followed(null, '검객'))
    expect(h.sent).toEqual([
      noticeTo('a', { kind: 'followStarted', name: '무한도사' }),
      noticeTo('c', { kind: 'followObserved', follower: '무한도사', leader: null }),
      noticeTo('s', { kind: 'followObserved', follower: '무한도사', leader: '검객' }),
    ])
  })

  it('group:followed의 옛 대장 이름은 투명해도 가리지 않는다 // command4.c:685', () => {
    const h = run({ others: [A, { ...B, ...INVISIBLE }], follows: [[SELF, 'b']] })

    expect(h.events).toEqual(followed('도인', '검객'))
  })
})

describe('createFollowHandler — 오류·격리', () => {
  it('라이브에 없으면 error{internal}이고 은신도 풀지 않는다', () => {
    const h = run({ self: null, others: [A] })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'g1' }])
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('방이 해석되지 않으면 error{internal}이다', () => {
    const h = run({ others: [A], overrides: { resolveRoom: () => undefined } })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'g1' }])
    expect(h.sent).toEqual([])
  })

  it('이름이 해석되지 않는 옛 대장에서 `나`로 떠나면 error{internal}이고 관계가 그대로다', () => {
    const h = run({ follows: [[SELF, 'ghost']] }, { target: '나' })

    expect(h.events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'g1' }])
    expect(h.followRegistry.leaderOf(SELF)).toBe('ghost')
  })

  it('옛 대장의 이름이 해석되지 않아도 새 대장을 따를 수 있다', () => {
    const h = run({ others: [A], follows: [[SELF, 'ghost']] })

    expect(h.events).toEqual(followed(null, '검객'))
    expect(h.followRegistry.leaderOf(SELF)).toBe('a')
  })

  it('송신 하나가 던져도 나머지 통지와 응답이 나간다', () => {
    const h = run({ others: [A, B, C], follows: [[SELF, 'b']], throwsFor: 'a' })

    expect(h.events).toEqual(followed('도인', '검객'))
    expect(h.sent.map((s) => s.to)).toEqual(['b', 'b', 'c'])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })

  it('다른 타입의 명령은 처리하지 않는다', () => {
    expect(setupFollow().fire(createFollowHandler, { type: 'group:list' })).toEqual([])
  })
})
