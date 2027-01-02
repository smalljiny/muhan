import { describe, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import type { WarStatus } from '../../family/familyWar.js'
import { WORLD_NOTICE_INTERVAL_SEC } from '../worldNoticeCooldown.js'
import { failFirstSend, membershipOf, SELF_NAME, setupFamily } from './family.testutil.js'
import { SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/** 선전포고 핸들러(family-war 스펙 §3.2) — 소속 정리, 표 읽기, 판정, 공지를 실 조립으로 잇는다. */

const OWN = makeFamily({ id: 1, name: '낭인', bossName: SELF_NAME })
const ENEMY = makeFamily({ id: 2, name: '사악', bossName: '나래' })
const THIRD = makeFamily({ id: 3, name: '회용', bossName: '다솜' })
const NONE: WarStatus = { kind: 'none' }

/** 세 두목이 접속해 있고 본인은 낭인의 두목이다. `quiet`은 잡담듣기를 끈 구경꾼이다. */
const PEACE = {
  families: [OWN, ENEMY, THIRD],
  memberships: [
    membershipOf(SELF, 'member', 1),
    membershipOf('narae', 'member', 2),
    membershipOf('dasom', 'member', 3),
    membershipOf('mate', 'member', 1),
  ],
  others: [
    { _id: 'narae', name: '나래' },
    { _id: 'dasom', name: '다솜' },
    { _id: 'mate', name: '마루' },
    { _id: 'quiet', name: '고요', noBroadcast: true },
  ],
}
const EVERYONE = [SELF, 'narae', 'dasom', 'mate', 'quiet']
const LISTENERS = EVERYONE.filter((id) => id !== 'quiet')

const war = (target: string): ClientCommand => ({ type: 'family:war', id: 'm1', target })
type Notice = Extract<ServerEvent, { type: 'chat:notice' }>['notice']
const DECLARED: Notice = { kind: 'warDeclared', family: '낭인', target: '사악' }

/** 두목들이 차례로 명령을 낸다. 명령마다 공지의 대기시간이 지난다. */
async function play(
  options: Parameters<typeof setupFamily>[0],
  ...turns: readonly (readonly [string, string])[]
) {
  const h = setupFamily(options)
  for (const [actor, target] of turns) {
    h.sent.length = 0
    expect(h.run(war(target), actor)).toEqual([])
    await settle()
    h.advance(WORLD_NOTICE_INTERVAL_SEC)
  }
  return h
}
type Played = Awaited<ReturnType<typeof play>>

function expectNoticed({ sent }: Played, notice: Notice, recipients: readonly string[]): void {
  expect(sent.map(({ to }) => to).sort()).toEqual([...recipients].sort())
  for (const { event } of sent) expect(event).toEqual({ type: 'chat:notice', notice })
}

function expectRejected({ sent }: Played, to: string, message: string): void {
  expect(sent).toEqual([{ to, event: ruleError(message) }])
}

describe('family:war — 상태를 바꾸는 길', () => {
  it('W7 선포는 잡담듣기를 끈 사람까지 모두에게 알린다', async () => {
    const h = await play(PEACE, [SELF, '사악'])

    expectNoticed(h, DECLARED, EVERYONE)
    expect(h.store.war.current()).toEqual({ kind: 'declared', challenger: OWN, target: ENEMY })
  })

  it('W8 건 쪽이 다시 치면 대상이 달라도 취소한다', async () => {
    const h = await play(PEACE, [SELF, '사악'], [SELF, '회용'])

    expectNoticed(h, { kind: 'warCancelled', family: '낭인' }, LISTENERS)
    expect(h.store.war.current()).toEqual(NONE)
  })

  it('W9 받은 쪽이 건 패거리를 대면 전쟁에 들어간다', async () => {
    const h = await play(PEACE, [SELF, '사악'], ['narae', '낭인'])

    expectNoticed(h, { kind: 'warAccepted', family: '사악' }, LISTENERS)
    expect(h.store.war.current()).toEqual({ kind: 'war', accepter: ENEMY, challenger: OWN })
  })

  it.each([
    ['취소', SELF, '사악', { kind: 'warCancelled', family: '낭인' }],
    ['수락', 'narae', '낭인', { kind: 'warAccepted', family: '사악' }],
  ] as const)(
    '%s를 친 본인은 잡담듣기를 꺼도 한 번 받는다',
    async (_label, actor, target, notice) => {
      const h = await play(PEACE, [SELF, '사악'])
      h.patchLive(actor, { noBroadcast: true })
      h.sent.length = 0

      h.run(war(target), actor)
      await settle()

      expectNoticed(h, notice, LISTENERS)
    },
  )

  it('취소한 뒤 다른 패거리가 선포할 수 있다', async () => {
    const h = await play(PEACE, [SELF, '사악'], [SELF, '사악'], ['dasom', '사악'])

    expectNoticed(h, { kind: 'warDeclared', family: '회용', target: '사악' }, EVERYONE)
  })

  it('송신 하나가 실패해도 상태는 바뀌고 나머지가 받는다', async () => {
    const h = setupFamily(PEACE)
    h.run(war('사악'))
    await settle()
    h.sent.length = 0
    h.advance(WORLD_NOTICE_INTERVAL_SEC)
    failFirstSend(h)

    h.run(war('사악'))
    await settle()

    expect(h.sent).toHaveLength(LISTENERS.length - 1)
    expect(h.logError).toHaveBeenCalledTimes(1)
    expect(h.store.war.current()).toEqual(NONE)
  })

  it('소속도 공지도 바꾸지 않고 패거리 레인을 거치지 않는다', async () => {
    // 패거리 레인은 거울이 켜진 사람만 쓴다.
    const h = setupFamily({ ...PEACE, self: { family: { id: 1 } } })
    const lane = vi.spyOn(h.deps.lane, 'submit')

    h.run(war('사악'))
    await settle()

    expect(h.store.war.current().kind).toBe('declared')
    expect(lane).not.toHaveBeenCalled()
    expect([...h.memberships.values()]).toEqual(PEACE.memberships)
    expect(h.news.size).toBe(0)
  })
})

describe('family:war — 공지의 대기시간', () => {
  /** 시계를 옮기지 않고 명령 하나를 낸다. `sent`에는 이 명령의 송신만 남는다. */
  async function call(h: Played, target: string, actor = SELF): Promise<void> {
    h.sent.length = 0
    h.run(war(target), actor)
    await settle()
  }

  it('선포하고 59초 뒤의 취소는 본인에게만 거부를 알리고 선포를 남긴다', async () => {
    const h = setupFamily(PEACE)
    await call(h, '사악')

    h.advance(59)
    await call(h, '사악')

    expectRejected(h, SELF, '1초만 기다리세요.')
    expect(h.store.war.current()).toEqual({ kind: 'declared', challenger: OWN, target: ENEMY })
  })

  it('선포하고 60초 뒤에는 취소된다', async () => {
    const h = setupFamily(PEACE)
    await call(h, '사악')

    h.advance(60)
    await call(h, '사악')

    expectNoticed(h, { kind: 'warCancelled', family: '낭인' }, LISTENERS)
    expect(h.store.war.current()).toEqual(NONE)
  })

  it('취소한 직후에는 다시 선포하지 못한다', async () => {
    const h = setupFamily(PEACE)
    await call(h, '사악')
    h.advance(60)
    await call(h, '사악')

    await call(h, '사악')

    expectRejected(h, SELF, '60초동안 기다리세요.')
    expect(h.store.war.current()).toEqual(NONE)
  })

  it('방금 공지를 낸 두목은 받은 선포를 수락하지 못한다', async () => {
    const h = setupFamily(PEACE)
    await call(h, '낭인', 'narae')
    h.advance(60)
    await call(h, '낭인', 'narae')
    await call(h, '사악')

    await call(h, '낭인', 'narae')

    expectRejected(h, 'narae', '60초동안 기다리세요.')
    expect(h.store.war.current()).toEqual({ kind: 'declared', challenger: OWN, target: ENEMY })
  })

  it('수락한 두목은 전쟁이 바로 끝나도 곧장 선포하지 못한다', async () => {
    const h = setupFamily(PEACE)
    await call(h, '사악')
    await call(h, '낭인', 'narae')
    h.store.war.change({ kind: 'none' })

    await call(h, '낭인', 'narae')

    expectRejected(h, 'narae', '60초동안 기다리세요.')
    expect(h.store.war.current()).toEqual(NONE)
  })

  it('다른 두목의 선포는 수락을 막지 않는다', async () => {
    const h = setupFamily(PEACE)
    await call(h, '사악')

    await call(h, '낭인', 'narae')

    expectNoticed(h, { kind: 'warAccepted', family: '사악' }, LISTENERS)
  })

  it.each([
    ['빈 대상', '', FAMILY_TEXT.warNoTarget],
    ['없는 이름', '없는파', FAMILY_TEXT.warNoSuchFamily],
  ])('대기 중에도 %s의 거부 문구가 먼저다', async (_label, target, message) => {
    const h = setupFamily(PEACE)
    await call(h, '사악')

    await call(h, target)

    expectRejected(h, SELF, message)
  })

  it('대기시간으로 거부된 시도는 대기시간을 늘리지 않는다', async () => {
    const h = setupFamily(PEACE)
    await call(h, '사악')
    h.advance(30)
    await call(h, '사악')
    expectRejected(h, SELF, '30초동안 기다리세요.')

    h.advance(30)
    await call(h, '사악')

    expect(h.store.war.current()).toEqual(NONE)
  })

  it('원래 판정으로 거부된 시도는 대기시간을 시작하지 않는다', async () => {
    const h = setupFamily(PEACE)
    await call(h, '낭인')
    expectRejected(h, SELF, FAMILY_TEXT.warSelf)

    await call(h, '사악')

    expectNoticed(h, DECLARED, EVERYONE)
  })
})

describe('family:war — 거부', () => {
  const DISSOLVED = { ...ENEMY, dissolved: true }

  it.each([
    ['W1 두목이 아닌 패거리원', 'mate', '사악', PEACE, FAMILY_TEXT.warNotBoss],
    ['W1 소속이 없는 사람은 대상이 비어도', 'quiet', '', PEACE, FAMILY_TEXT.warNotBoss],
    ['W2 빈 대상', SELF, '', PEACE, FAMILY_TEXT.warNoTarget],
    ['W3 없는 이름', SELF, '없는파', PEACE, FAMILY_TEXT.warNoSuchFamily],
    [
      'W4 상대 두목이 나가 있다',
      SELF,
      '사악',
      { ...PEACE, others: PEACE.others.slice(1) },
      FAMILY_TEXT.warBossOffline('나래'),
    ],
    [
      'W4 두목과 대소문자만 다른 사람은 두목이 아니다',
      SELF,
      '사악',
      {
        ...PEACE,
        families: [OWN, { ...ENEMY, bossName: 'Narae' }],
        others: [{ _id: 'x', name: 'narae' }],
      },
      FAMILY_TEXT.warBossOffline('Narae'),
    ],
    [
      'W4 해체한 패거리',
      SELF,
      '사악',
      { ...PEACE, families: [OWN, DISSOLVED] },
      FAMILY_TEXT.warBossOffline('*해체*'),
    ],
    ['W5 자기 패거리', SELF, '낭인', PEACE, FAMILY_TEXT.warSelf],
  ])('%s', async (_label, actor, target, options, message) => {
    const h = await play(options, [actor, target])

    expectRejected(h, actor, message)
    expect(h.store.war.current()).toEqual(NONE)
  })

  it.each([
    [
      'W6 전쟁 중이면 당사자도',
      [
        [SELF, '사악'],
        ['narae', '낭인'],
        [SELF, '사악'],
      ],
      FAMILY_TEXT.warOngoing,
    ],
    [
      'W6 제삼의 패거리도',
      [
        [SELF, '사악'],
        ['narae', '낭인'],
        ['dasom', '사악'],
      ],
      FAMILY_TEXT.warOngoing,
    ],
    [
      'W10 받은 쪽이 다른 패거리를 댄다',
      [
        [SELF, '사악'],
        ['narae', '회용'],
      ],
      FAMILY_TEXT.warOtherApplied,
    ],
    [
      'W11 다른 두 패거리의 선포가 있다',
      [
        [SELF, '사악'],
        ['dasom', '낭인'],
      ],
      FAMILY_TEXT.warOthersPreparing,
    ],
  ] as const)('%s', async (_label, turns, message) => {
    const h = await play(PEACE, ...turns.slice(0, -1))
    const before = h.store.war.current()
    const [actor, target] = turns.at(-1) ?? ['', '']
    h.sent.length = 0

    h.run(war(target), actor)
    await settle()

    expectRejected(h, actor, message)
    expect(h.store.war.current()).toEqual(before)
  })
})

describe('family:war — 이름과 두목', () => {
  it('투명한 두목도 접속한 것으로 본다', async () => {
    const [narae, ...rest] = PEACE.others
    const h = await play(
      { ...PEACE, others: [{ ...narae, name: '나래', _id: 'narae', dmInvisible: true }, ...rest] },
      [SELF, '사악'],
    )

    expectNoticed(h, DECLARED, EVERYONE)
  })

  it('영문 대문자가 든 패거리를 소문자로 대고 저장된 이름으로 알린다', async () => {
    const h = await play({ ...PEACE, families: [OWN, { ...ENEMY, name: 'Dragon' }] }, [
      SELF,
      'dragon',
    ])

    expectNoticed(h, { ...DECLARED, target: 'Dragon' }, EVERYONE)
  })

  it('정확히 같은 이름의 패거리가 번호가 커도 먼저다', async () => {
    const h = await play(
      { ...PEACE, families: [OWN, { ...ENEMY, name: 'Dragon' }, { ...THIRD, name: 'dragon' }] },
      [SELF, 'dragon'],
    )

    expect(h.store.war.current()).toMatchObject({ kind: 'declared', target: { id: 3 } })
  })

  it('금지 문자가 든 두 이름을 다듬어 알린다', async () => {
    const h = await play(
      {
        ...PEACE,
        families: [
          { ...OWN, name: '낭\u200B인' },
          { ...ENEMY, name: '사\u200B악' },
        ],
      },
      [SELF, '사악'],
    )

    expectNoticed(h, DECLARED, EVERYONE)
  })

  it('소속을 읽은 뒤 두목이 바뀐 표를 읽으면 두목이 아니다', async () => {
    const h = setupFamily(PEACE)
    const list = h.store.listFamilies
    vi.spyOn(h.store, 'listFamilies').mockImplementationOnce(() => {
      h.families.set(1, { ...OWN, bossName: '마루' })
      return list()
    })

    h.run(war('사악'))
    await settle()

    expectRejected(h, SELF, FAMILY_TEXT.warNotBoss)
  })
})

describe('family:war — 패거리가 바뀐 뒤', () => {
  it.each([
    ['해체되면', { dissolved: true }],
    ['같은 번호로 다시 만들어지면', { createdAt: new Date(1) }],
  ])('전쟁하던 패거리가 %s 다른 패거리가 바로 선포한다', async (_label, patch) => {
    const h = await play(PEACE, [SELF, '사악'], ['narae', '낭인'])
    h.families.set(2, { ...ENEMY, ...patch })
    h.sent.length = 0

    h.run(war('낭인'), 'dasom')
    await settle()

    expectNoticed(h, { kind: 'warDeclared', family: '회용', target: '낭인' }, EVERYONE)
  })
})

describe('family:war — 표를 읽는 사이', () => {
  /** 표 읽기가 `release` 전까지 풀리지 않는다. */
  async function holdList(options = PEACE) {
    const h = setupFamily(options)
    const list = h.store.listFamilies
    let release = (): void => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    vi.spyOn(h.store, 'listFamilies').mockImplementationOnce(async () => {
      const listed = await list()
      await gate
      return listed
    })
    h.run(war('사악'))
    await settle()
    return { h, release: () => (release(), settle()) }
  }

  it('행위자가 나가면 상태도 공지도 없다', async () => {
    const { h, release } = await holdList()
    h.liveRegistry.remove(SELF)

    await release()

    expect(h.sent).toEqual([])
    expect(h.store.war.current()).toEqual(NONE)
  })

  it('상대 두목이 나가면 접속하지 않은 것으로 본다', async () => {
    const { h, release } = await holdList()
    h.liveRegistry.remove('narae')

    await release()

    expectRejected(h, SELF, FAMILY_TEXT.warBossOffline('나래'))
  })

  it('다른 두목이 먼저 선포하면 그 상태로 판정한다', async () => {
    const { h, release } = await holdList()
    h.run(war('사악'), 'dasom')
    await settle()
    h.sent.length = 0

    await release()

    expectRejected(h, SELF, FAMILY_TEXT.warOthersPreparing)
  })
})

it('표 읽기가 실패하면 내부 오류로 답하고 상태를 바꾸지 않는다', async () => {
  const h = setupFamily(PEACE)
  vi.spyOn(h.store, 'listFamilies').mockRejectedValueOnce(new Error('boom'))

  h.run(war('사악'))
  await settle()

  expect(h.eventsTo()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'm1' }])
  expect(h.store.war.current()).toEqual(NONE)
})
