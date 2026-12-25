import { describe, expect, it } from 'vitest'
import { GROUP_TEXT, type ClientCommand } from 'shared'
import { createLoseHandler } from './follow.js'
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

/** group:lose 핸들러 — 스펙 §3.5 0~4단계와 §1.1.3 L1~L8(원본 command4.c:728-808). */

type LoseCommand = Extract<ClientCommand, { type: 'group:lose' }>

const A: Person = { _id: 'a', name: '검객' }
const B: Person = { _id: 'b', name: '검객나' }
const C: Person = { _id: 'c', name: '구경꾼' }

function run(options: FollowSetupOptions, command: Partial<LoseCommand> = {}) {
  const h = setupFollow(options)
  const events = h.fire(createLoseHandler, { type: 'group:lose', id: 'g1', ...command })
  return { ...h, events }
}

const lost = (role: 'leader' | 'follower', name: string | null) => [
  { type: 'group:lost', role, name },
]

describe('createLoseHandler — 인자 없음(대장 떠나기)', () => {
  it('L1 대장이 없으면 거부한다. 따르는 사람이 있어도 같다 // command4.c:740', () => {
    const h = run({ others: [A], follows: [['a', SELF]] })

    expect(h.events).toEqual(rejected(GROUP_TEXT.loseNotFollowing))
    expect(h.followRegistry.followersOf(SELF)).toEqual(['a'])
    expect(h.sent).toEqual([])
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('L2 대장을 떠나고 대장에게만 알린다. 은신은 풀지 않는다 // command4.c:745-764', () => {
    const h = run({ others: [A, C], follows: [[SELF, 'a']] })

    expect(h.events).toEqual(lost('leader', '검객'))
    expect(h.followRegistry.leaderOf(SELF)).toBeUndefined()
    expect(h.sent).toEqual([noticeTo('a', { kind: 'followerQuit', name: '무한도사' })])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it('L2 본인이 PDMINV면 대장에게 알리지 않는다 // command4.c:762', () => {
    const h = run({ self: { dmInvisible: true }, others: [A], follows: [[SELF, 'a']] })

    expect(h.events).toEqual(lost('leader', '검객'))
    expect(h.sent).toEqual([])
  })

  it.each([
    { name: '감지하지 못하면 가린다', self: {}, expected: null },
    { name: '감지하면 보인다', self: DETECTS, expected: '검객' },
  ])('L2 투명한 대장의 이름은 본인이 $name // command4.c:761', ({ self, expected }) => {
    const h = run({ self, others: [{ ...A, ...INVISIBLE }], follows: [[SELF, 'a']] })

    expect(h.events).toEqual(lost('leader', expected))
  })

  it('L2 투명한 본인의 이름은 대장 시점으로 가린다 // command4.c:763', () => {
    const h = run({ self: INVISIBLE, others: [A], follows: [[SELF, 'a']] })

    expect(h.sent).toEqual([noticeTo('a', { kind: 'followerQuit', name: null })])
  })
})

describe('createLoseHandler — 인자 있음(내보내기)', () => {
  it.each<{ name: string; options: FollowSetupOptions; command?: Partial<LoseCommand> }>([
    {
      name: '같은 방이지만 나를 따르지 않는 사람 // command4.c:770',
      options: { others: [A] },
    },
    {
      name: '내 대장 // command4.c:770',
      options: { others: [A], follows: [[SELF, 'a']] },
    },
    {
      name: '투명한 따르는 사람 + PDINVI 없음 // creature.c:45',
      options: { others: [{ ...A, ...INVISIBLE }], follows: [['a', SELF]] },
    },
    {
      name: '서수 99 // command4.c:771',
      options: { others: [A], follows: [['a', SELF]] },
      command: { ordinal: 99 },
    },
  ])('L4 $name', ({ options, command }) => {
    const before = options.follows ?? []
    const h = run(options, { target: '검객', ...command })

    expect(h.events).toEqual(rejected(GROUP_TEXT.loseNotFollower))
    for (const [follower, leader] of before) {
      expect(h.followRegistry.leaderOf(follower)).toBe(leader)
    }
    expect(h.sent).toEqual([])
    // L3 command4.c:767 — 거부여도 은신을 푼다.
    expect(h.releaseStealth.mock.calls).toEqual([[SELF]])
  })

  it('L7·L8 내보내진 사람에게만 알리고 방에는 보내지 않는다 // command4.c:799-803', () => {
    const h = run({ others: [A, C], follows: [['a', SELF]] }, { target: '검객' })

    expect(h.events).toEqual(lost('follower', '검객'))
    expect(h.followRegistry.leaderOf('a')).toBeUndefined()
    expect(h.sent).toEqual([noticeTo('a', { kind: 'expelled', name: '무한도사' })])
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
  })

  it('이름이 해석되지 않는 따르는 사람은 후보가 아니고 관계도 그대로다', () => {
    const follows = [
      ['a', SELF],
      ['ghost', SELF],
    ] as const
    const h = run({ others: [A], follows }, { target: '검객', ordinal: 1 })

    expect(h.events).toEqual(lost('follower', '검객'))
    expect(h.followRegistry.followersOf(SELF)).toEqual(['ghost'])
  })

  it('L4 다른 방에 있는 따르는 사람도 내보낸다 // command4.c:770', () => {
    const h = run(
      { others: [{ ...A, currentRoom: AWAY }], follows: [['a', SELF]] },
      { target: '검객' },
    )

    expect(h.events).toEqual(lost('follower', '검객'))
    expect(h.sent).toEqual([noticeTo('a', { kind: 'expelled', name: '무한도사' })])
  })

  it('L4 서수는 최근에 따른 순서로 센다 // command4.c:770', () => {
    const follows = [
      ['a', SELF],
      ['b', SELF],
    ] as const
    const first = run({ others: [A, B], follows }, { target: '검객' })
    const second = run({ others: [A, B], follows }, { target: '검객', ordinal: 2 })

    expect(first.events).toEqual(lost('follower', '검객나'))
    expect(second.events).toEqual(lost('follower', '검객'))
    expect(second.followRegistry.followersOf(SELF)).toEqual(['b'])
  })

  it('감지하면 투명한 따르는 사람도 이름을 가리지 않고 내보낸다 // command4.c:799', () => {
    const h = run(
      { self: DETECTS, others: [{ ...A, ...INVISIBLE }], follows: [['a', SELF]] },
      { target: '검객' },
    )

    expect(h.events).toEqual(lost('follower', '검객'))
  })

  it('L7 본인이 투명하면 내보내진 사람에게 이름을 가린다 // command4.c:801', () => {
    const h = run({ self: INVISIBLE, others: [A], follows: [['a', SELF]] }, { target: '검객' })

    expect(h.sent).toEqual([noticeTo('a', { kind: 'expelled', name: null })])
  })

  it('L7 본인이 PDMINV면 알리지 않는다 // command4.c:800', () => {
    const h = run(
      { self: { dmInvisible: true }, others: [A], follows: [['a', SELF]] },
      { target: '검객' },
    )

    expect(h.events).toEqual(lost('follower', '검객'))
    expect(h.sent).toEqual([])
  })
})

describe('createLoseHandler — 오류·격리', () => {
  it('라이브에 없으면 error{internal}이다', () => {
    expect(run({ self: null }).events).toMatchObject([
      { type: 'error', code: 'internal', correlationId: 'g1' },
    ])
  })

  it('id가 없으면 correlationId 없이 거부한다', () => {
    expect(setupFollow().fire(createLoseHandler, { type: 'group:lose' })).toEqual([
      { type: 'error', code: 'rule_rejected', message: GROUP_TEXT.loseNotFollowing },
    ])
  })

  it('통지 송신이 던져도 응답은 나가고 관계는 끊긴다', () => {
    const h = run({ others: [A], follows: [['a', SELF]], throwsFor: 'a' }, { target: '검객' })

    expect(h.events).toEqual(lost('follower', '검객'))
    expect(h.followRegistry.leaderOf('a')).toBeUndefined()
    expect(h.logError).toHaveBeenCalledTimes(1)
  })

  it('다른 타입의 명령은 처리하지 않는다', () => {
    expect(setupFollow().fire(createLoseHandler, { type: 'group:list' })).toEqual([])
  })
})
