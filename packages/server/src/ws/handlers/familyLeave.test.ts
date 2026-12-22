import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  failFirstSend,
  membershipOf,
  playFamily,
  SELF_NAME,
  setupFamily,
} from './family.testutil.js'
import { SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/**
 * 패거리탈퇴(family-guild-membership 스펙 §3.5, 원본 out_family·exit_family command11.c:650-728) — 판정 L1~L7과
 * 행을 지운 뒤의 재판정·되돌리기. 가입보조금이 10만 냥이라 탈퇴비는 20만 냥이다. `예`가 아닌 답(L5 :703)은
 * 입력란이 맡아 서버 명령이 없다.
 */

const OPEN: ClientCommand = { type: 'family:leaveOpen', id: 'm1' }
const LEAVE: ClientCommand = { type: 'family:leave', id: 'm1' }

const ROW = membershipOf(SELF, 'member', 1, 3)
const APPLICATION = membershipOf(SELF, 'applicant')
const READY = {
  families: [makeFamily({ subsidyUnits: 10 })],
  self: { gold: 250_000, family: { id: 1 }, familyRecall: true },
  others: [{ _id: 'deaf', name: 'Deaf', gold: 7, noBroadcast: true }],
  memberships: [ROW],
}

const ASK: ServerEvent = { type: 'family:composing', step: 'leave' }
const CANCELLED: ServerEvent = { type: 'family:result', result: { kind: 'applicationCancelled' } }
const NOT_MEMBER = ruleError(FAMILY_TEXT.leaveNotMember)
// command11.c:710-711 두 줄
const SHORT_OF_GOLD = ruleError(`${FAMILY_TEXT.leaveShortOfGold}\n${FAMILY_TEXT.leaveDeclined}`)
const left = (gold: number): ServerEvent => ({
  type: 'family:result',
  result: { kind: 'left', gold },
})
const NOTICE: ServerEvent = {
  type: 'chat:notice',
  notice: { kind: 'familyLeft', name: SELF_NAME, family: '낭인' },
}

/** 준 필드만 맞춰 보는 이벤트. */
const containing = (fields: object): unknown => expect.objectContaining(fields)

type Harness = ReturnType<typeof setupFamily>

/** 행을 지우기 직전과 되살리기 직전에 일을 끼우고 탈퇴를 끝까지 돌린다. */
async function leaveWhile(
  onRemove: (h: Harness) => void,
  onRestore: (h: Harness) => void = () => undefined,
): Promise<Harness> {
  const h = setupFamily({
    ...READY,
    beforeWrite: (method) => {
      if (method === 'removeMember') onRemove(h)
      if (method === 'restoreMember') onRestore(h)
    },
  })
  expect(h.run(LEAVE)).toEqual([])
  await settle()
  return h
}

describe.each([
  ['family:leaveOpen', OPEN],
  ['family:leave', LEAVE],
] as const)('%s — 선행 판정', (_type, command) => {
  it('L1(:680) 두목이면 거부하고 소속을 그대로 둔다', async () => {
    const h = await playFamily({ ...READY, self: { ...READY.self, name: '가람' } }, command)

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.leaveBossCannot) }])
    expect(h.memberships.get(SELF)).toEqual(ROW)
    expect(h.marks).toEqual([])
  })

  it('L2(:685) 신청자면 묻지 않고 신청을 취소한다', async () => {
    const h = await playFamily(
      { ...READY, self: { gold: 250_000 }, memberships: [APPLICATION] },
      command,
    )

    expect(h.sent).toEqual([{ to: SELF, event: CANCELLED }])
    expect(h.memberships.size).toBe(0)
    expect([h.goldOf(), h.marks]).toEqual([250_000, []])
  })

  it('L3(:692) 소속이 없으면 거부한다', async () => {
    const h = await playFamily({ ...READY, self: {}, memberships: [] }, command)

    expect(h.sent).toEqual([{ to: SELF, event: NOT_MEMBER }])
  })

  it('취소하는 사이 신청이 허가됐으면 탈퇴시키지 않고 확인부터 묻는다', async () => {
    const h = setupFamily({
      ...READY,
      memberships: [APPLICATION],
      beforeWrite: () => void h.memberships.set(SELF, ROW),
    })
    h.run(command)
    await settle()

    expect(h.sent).toEqual([{ to: SELF, event: ASK }])
    expect([h.memberships.get(SELF), h.mirrorOf(), h.goldOf()]).toEqual([ROW, { id: 1 }, 250_000])
  })
})

describe('family:leaveOpen', () => {
  it('L4(:699) 패거리원이면 소지금을 보지 않고 확인을 묻고 아무것도 바꾸지 않는다', async () => {
    const h = await playFamily({ ...READY, self: { ...READY.self, gold: 0 } }, OPEN)

    expect(h.sent).toEqual([{ to: SELF, event: ASK }])
    expect(h.memberships.get(SELF)).toEqual(ROW)
    expect(h.marks).toEqual([])
  })
})

describe('family:leave', () => {
  it('L7(:715-723) 탈퇴비를 없애고 소속을 지운 뒤 본인과 전 서버에 알린다', async () => {
    const h = await playFamily(READY, LEAVE)

    expect(h.memberships.size).toBe(0)
    expect([h.goldOf(), h.goldOf('deaf')]).toEqual([50_000, 7])
    expect(h.mirrorOf()).toBeNull()
    // 원본은 PFRTUN을 끄지 않는다.
    expect(h.liveRegistry.get(SELF)?.character.familyRecall).toBe(true)
    expect(h.marks).toEqual([{ kind: 'dirty', id: SELF }])
    expect(h.sent).toEqual([
      { to: SELF, event: left(50_000) },
      { to: SELF, event: containing({ type: 'character:stats', gold: 50_000 }) },
      // 잡담듣기 거부자도 받는다(broadcast_all).
      ...[SELF, 'deaf'].map((to) => ({ to, event: NOTICE })),
    ])
  })

  it.each([
    ['탈퇴비와 같으면 0냥으로 탈퇴한다', 200_000, left(0), 0],
    ['1냥 모자라면 L6(:709) 두 줄로 거부한다', 199_999, SHORT_OF_GOLD, 1],
  ])('소지금이 %s', async (_name, gold, first, rows) => {
    const h = await playFamily({ ...READY, self: { ...READY.self, gold } }, LEAVE)

    expect(h.eventsTo()[0]).toEqual(first)
    expect(h.memberships.size).toBe(rows)
    // 판정에서 거부하면 행을 지웠다 되살리지도 않는다.
    expect(h.calls.filter(({ method }) => method === 'removeMember')).toHaveLength(1 - rows)
  })

  it('동시에 두 번 보내도 탈퇴비는 한 번만 낸다', async () => {
    const h = await playFamily({ ...READY, self: { ...READY.self, gold: 900_000 } }, LEAVE, LEAVE)

    expect(h.goldOf()).toBe(700_000)
    expect(h.eventsTo().at(-1)).toEqual(NOT_MEMBER)
  })

  it('본인에게 보내다 던져도 전 서버 공지를 보낸다', async () => {
    const h = setupFamily(READY)
    failFirstSend(h)
    h.run(LEAVE)
    await settle()

    expect(h.eventsTo('deaf')).toEqual([NOTICE])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })
})

describe('family:leave — 행을 지우는 동안 바뀐 상태', () => {
  it('소지금이 모자라지면 행을 원래 가입 시각으로 되살리고 L6으로 거부한다', async () => {
    const h = await leaveWhile((h) => h.patchLive(SELF, { gold: 199_999 }))

    expect(h.sent).toEqual([{ to: SELF, event: SHORT_OF_GOLD }])
    expect(h.memberships.get(SELF)).toEqual(ROW)
    expect([h.goldOf(), h.mirrorOf(), h.marks]).toEqual([199_999, { id: 1 }, []])
  })

  it('본인이 나가면 행을 되살리고 아무것도 보내지 않는다', async () => {
    const h = await leaveWhile((h) => void h.liveRegistry.remove(SELF))

    expect(h.sent).toEqual([])
    expect(h.memberships.get(SELF)).toEqual(ROW)
    expect([h.liveRegistry.has(SELF), h.marks]).toEqual([false, []])
  })

  it('바뀐 소지금 위에서 탈퇴비를 뺀다', async () => {
    const h = await leaveWhile((h) => h.patchLive(SELF, { gold: 300_000, level: 9 }))

    expect(h.goldOf()).toBe(100_000)
    expect(h.liveRegistry.get(SELF)?.character.level).toBe(9)
    expect(h.eventsTo()[0]).toEqual(left(100_000))
  })

  it.each([
    ['소지금이 모자란', (h: Harness) => h.patchLive(SELF, { gold: 0 })],
    ['나갔다 돌아온', (h: Harness) => void h.liveRegistry.remove(SELF)],
  ])('%s 사이 다른 정리가 거울을 껐으면 되살린 뒤 다시 켠다', async (_name, change) => {
    const h = await leaveWhile(change, (h) => {
      const character = makeCharacter({ _id: SELF, name: SELF_NAME, family: null })
      h.liveRegistry.register({ character, inventory: [] })
    })

    expect(h.memberships.get(SELF)).toEqual(ROW)
    expect(h.mirrorOf()).toEqual({ id: 1 })
  })

  it('행이 먼저 지워졌으면 탈퇴비를 받지 않고 거울을 끄고 L3으로 거부한다', async () => {
    const h = await leaveWhile((h) => void h.memberships.delete(SELF))

    expect(h.sent).toEqual([{ to: SELF, event: NOT_MEMBER }])
    expect([h.goldOf(), h.mirrorOf()]).toEqual([250_000, null])
    expect(h.calls.filter(({ method }) => method === 'restoreMember')).toEqual([])
  })

  it('되살리기 쓰기가 던지면 내부 오류로 답하고 금화를 빼지 않는다', async () => {
    const h = await leaveWhile(
      (h) => h.patchLive(SELF, { gold: 100 }),
      () => {
        throw new Error('db boom')
      },
    )

    expect(h.sent).toEqual([
      { to: SELF, event: containing({ code: 'internal', correlationId: 'm1' }) },
    ])
    expect([h.goldOf(), h.marks]).toEqual([100, []])
    // 손으로 복구할 원래 행을 남긴다.
    expect(h.logError).toHaveBeenCalledWith(containing(ROW), expect.anything())
  })

  it('그 사이 다른 소속이 생겨 되살리지 못하면 원래 행을 기록하고 새 소속을 둔다', async () => {
    const other = membershipOf(SELF, 'applicant', 1, 5)
    const h = await leaveWhile(
      (h) => h.patchLive(SELF, { gold: 100 }),
      (h) => void h.memberships.set(SELF, other),
    )

    expect(h.memberships.get(SELF)).toEqual(other)
    expect(h.logError).toHaveBeenCalledWith(containing(ROW), expect.anything())
  })
})
