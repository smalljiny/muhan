import { describe, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import {
  BLINDED,
  holdOnce,
  membershipOf,
  NOW_DATE,
  setupFamily,
  type FamilySetupOptions,
} from './family.testutil.js'
import { DETECTS, INVISIBLE, SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/**
 * 가입허가(family-guild-membership 스펙 §3.5, 원본 boss_family command11.c:585-648) — 판정 A1~A6과 행을 올린 뒤의
 * 재판정·되돌리기. 행위자가 두목 `가람`이고 가입보조금은 10만 냥이다.
 */

const approve = (target = 'Alice'): ClientCommand => ({ type: 'family:approve', id: 'm1', target })
const MEMBERS: ClientCommand = { type: 'family:members' }

const APPLICATION = membershipOf('a', 'applicant', 1, 2)
const BOSS = { name: '가람', gold: 150_000, family: { id: 1 } }
const ALICE = { _id: 'a', name: 'Alice', gold: 500 }
const READY = {
  families: [makeFamily({ subsidyUnits: 10 })],
  self: BOSS,
  others: [ALICE],
  memberships: [membershipOf(SELF), APPLICATION],
}

const APPROVED: ServerEvent = {
  type: 'family:result',
  result: { kind: 'approved', name: 'Alice' },
}
const JOINED: ServerEvent = {
  type: 'chat:notice',
  notice: { kind: 'familyJoined', name: 'Alice', family: '낭인' },
}
const gift = (gold: number): ServerEvent => ({
  type: 'family:notice',
  notice: { kind: 'joinApproved', gold },
})

/** 능력치 창 갱신 — 바뀐 뒤의 소지금을 싣는다. */
const stats = (gold: number): unknown => expect.objectContaining({ type: 'character:stats', gold })

type Harness = ReturnType<typeof setupFamily>

/** 허가 한 번을 끝까지 돌린다. */
async function runToEnd(h: Harness, command = approve()): Promise<void> {
  expect(h.run(command)).toEqual([])
  await settle()
}

async function play(options: FamilySetupOptions, command = approve()): Promise<Harness> {
  const h = setupFamily(options)
  await runToEnd(h, command)
  return h
}

/** 신청 행을 올리는 쓰기가 끝나고 허가 흐름이 이어지기 전에 `work`를 끼운다. */
function afterPromote(h: Harness, work: () => void | Promise<void>): void {
  const original = h.store.promoteApplicant
  vi.spyOn(h.store, 'promoteApplicant').mockImplementationOnce(async (...args) => {
    const promoted = await original(...args)
    await work()
    return promoted
  })
}

const demotions = (h: Harness) => h.calls.filter(({ method }) => method === 'demoteMember')

/** 거부 하나만 갔고 신청 행·금액·거울·마킹이 모두 그대로다. */
function expectUntouched(h: Harness, message: string): void {
  expect(h.sent).toEqual([{ to: SELF, event: ruleError(message) }])
  expect(h.memberships.get('a')).toEqual(APPLICATION)
  expect(h.marks).toEqual([])
}

describe('family:approve — 거부', () => {
  const pick = (overrides: FamilySetupOptions) => ({ ...READY, ...overrides })

  it.each<[string, FamilySetupOptions, string, string]>([
    [
      'A1(:602) 두목이 아님',
      pick({ self: { ...BOSS, name: '나리' } }),
      '',
      FAMILY_TEXT.approveNotBoss,
    ],
    [
      'A1(:602) 두목 이름이어도 신청 중임',
      pick({
        self: { ...BOSS, family: undefined },
        memberships: [membershipOf(SELF, 'applicant'), APPLICATION],
      }),
      'Alice',
      FAMILY_TEXT.approveNotBoss,
    ],
    ['A2(:606) 대상 이름이 없음', READY, '', FAMILY_TEXT.approveNoTarget],
    ['A3(:615) 접속하지 않음', pick({ others: [] }), 'Alice', FAMILY_TEXT.targetNotOnline],
    [
      'A3(:615) DM 투명',
      pick({ self: { ...BOSS, ...DETECTS }, others: [{ ...ALICE, dmInvisible: true }] }),
      'Alice',
      FAMILY_TEXT.targetNotOnline,
    ],
    [
      'A3(:615) 본인 실명',
      pick({ self: { ...BOSS, ...BLINDED } }),
      'Alice',
      FAMILY_TEXT.targetNotOnline,
    ],
    [
      'A3(:616) 감지 없는 투명',
      pick({ others: [{ ...ALICE, ...INVISIBLE }] }),
      'Alice',
      FAMILY_TEXT.targetNotOnline,
    ],
    ['A4(:621) 본인', READY, '가람', FAMILY_TEXT.approveNotApplicant],
    [
      'A5(:629) 소지금이 1냥 모자람',
      pick({ self: { ...BOSS, gold: 99_999 } }),
      'Alice',
      FAMILY_TEXT.approveShortOfGold,
    ],
  ])('%s', async (_name, options, target, message) => {
    const h = await play(options, approve(target))

    expectUntouched(h, message)
  })

  it.each([
    ['신청하지 않음', []],
    ['다른 패거리 신청자', [membershipOf('a', 'applicant', 2)]],
    ['이미 패거리원', [membershipOf('a')]],
  ])('A4(:621) %s이면 거부하고 행을 그대로 둔다', async (_name, rows) => {
    const h = await play({ ...READY, memberships: [membershipOf(SELF), ...rows] })

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.approveNotApplicant) }])
    expect(h.memberships.get('a')).toEqual(rows[0])
    expect(h.marks).toEqual([])
  })

  it('판정 뒤 신청이 취소돼 행을 올리지 못하면 A4이고 되돌리기 쓰기를 하지 않는다', async () => {
    const h = setupFamily({ ...READY, beforeWrite: () => void h.memberships.delete('a') })
    await runToEnd(h)

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.approveNotApplicant) }])
    expect(h.memberships.has('a')).toBe(false)
    expect(demotions(h)).toEqual([])
  })
})

describe('family:approve — 허가', () => {
  it('A6(:635-645) 보조금을 옮기고 받는 쪽부터 마킹한 뒤 두목·전 서버·대상 순서로 알린다', async () => {
    const h = await play({
      ...READY,
      // 잡담듣기 거부자도 받는다(broadcast_all).
      others: [ALICE, { _id: 'deaf', name: 'Deaf', noBroadcast: true }],
    })

    expect(h.memberships.get('a')).toEqual({ ...APPLICATION, status: 'member', since: NOW_DATE })
    expect([h.goldOf(), h.goldOf('a')]).toEqual([50_000, 100_500])
    expect(h.mirrorOf('a')).toEqual({ id: 1 })
    expect(h.marks).toEqual([
      { kind: 'dirty', id: 'a' },
      { kind: 'relocating', id: SELF },
    ])
    expect(h.sent).toEqual([
      { to: SELF, event: APPROVED },
      { to: SELF, event: stats(50_000) },
      ...[SELF, 'a', 'deaf'].map((to) => ({ to, event: JOINED })),
      { to: 'a', event: gift(100_500) },
      { to: 'a', event: stats(100_500) },
    ])
  })

  it('가입보조금이 0이면 돈이 없는 두목도 허가한다', async () => {
    const h = await play({
      ...READY,
      families: [makeFamily({ subsidyUnits: 0 })],
      self: { ...BOSS, gold: 0 },
    })

    expect(h.eventsTo()).toEqual([APPROVED, stats(0), JOINED])
    expect(h.eventsTo('a')).toEqual([JOINED, gift(500), stats(500)])
    expect(h.mirrorOf('a')).toEqual({ id: 1 })
  })

  it('투명 감지로 찾은 투명한 대상을 허가해도 두 사람의 투명은 그대로다', async () => {
    const h = await play({
      ...READY,
      self: { ...BOSS, buffs: { ...DETECTS.buffs, ...INVISIBLE.buffs } },
      others: [{ ...ALICE, ...INVISIBLE }],
    })

    expect(h.eventsTo()).toEqual([APPROVED, stats(50_000), JOINED])
    expect(h.liveRegistry.get(SELF)?.character.buffs).toMatchObject(INVISIBLE.buffs)
    expect(h.liveRegistry.get('a')?.character.buffs).toEqual(INVISIBLE.buffs)
  })

  it('같은 신청자를 동시에 두 번 허가해도 보조금은 한 번만 옮긴다', async () => {
    const h = setupFamily({ ...READY, self: { ...BOSS, gold: 1_000_000 } })
    h.run(approve())
    h.run(approve())
    await settle()

    expect(h.eventsTo()).toEqual([
      APPROVED,
      stats(900_000),
      JOINED,
      ruleError(FAMILY_TEXT.approveNotApplicant),
    ])
    expect([h.goldOf(), h.goldOf('a')]).toEqual([900_000, 100_500])
  })

  it('본인에게 보내다 던져도 대상 통지와 전 서버 공지를 보낸다', async () => {
    const h = setupFamily(READY)
    const send = h.deps.sendToCharacter
    vi.spyOn(h.deps, 'sendToCharacter')
      .mockImplementationOnce(() => {
        throw new Error('send boom')
      })
      .mockImplementation(send)
    await runToEnd(h)

    expect(h.eventsTo('a')).toEqual([JOINED, gift(100_500), stats(100_500)])
    expect(h.eventsTo()).toEqual([stats(50_000), JOINED])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })
})

describe('family:approve — 행을 올리는 동안 바뀐 상태', () => {
  it('두목의 소지금이 모자라지면 행을 신청 시각까지 되돌리고 A5로 거부한다', async () => {
    const h = setupFamily({
      ...READY,
      beforeWrite: (method) => {
        if (method === 'promoteApplicant') h.patchLive(SELF, { gold: 99_999 })
      },
    })
    await runToEnd(h)

    expectUntouched(h, FAMILY_TEXT.approveShortOfGold)
    expect(demotions(h)).toHaveLength(1)
    expect([h.goldOf(), h.goldOf('a')]).toEqual([99_999, 500])
  })

  it.each([
    ['대상', 'a'],
    ['두목', SELF],
  ])('%s이 나가면 행을 되돌리고 A3으로 거부한다', async (_name, gone) => {
    const h = setupFamily({
      ...READY,
      beforeWrite: (method) => {
        if (method === 'promoteApplicant') h.liveRegistry.remove(gone)
      },
    })
    await runToEnd(h)

    expectUntouched(h, FAMILY_TEXT.targetNotOnline)
    expect(demotions(h)).toHaveLength(1)
    expect(h.liveRegistry.has(gone)).toBe(false)
  })

  it('그 사이 바뀐 소지금 위에서 옮기고, 대상이 투명해져도 가시성은 다시 보지 않는다', async () => {
    const h = setupFamily({
      ...READY,
      beforeWrite: (method) => {
        if (method !== 'promoteApplicant') return
        h.patchLive(SELF, { gold: 300_000 })
        h.patchLive('a', { gold: 7, ...INVISIBLE })
      },
    })
    await runToEnd(h)

    expect([h.goldOf(), h.goldOf('a')]).toEqual([200_000, 100_007])
    expect(h.liveRegistry.get('a')?.character.buffs).toEqual(INVISIBLE.buffs)
  })

  it('대상 쪽 정리가 거울을 먼저 켰어도 보조금을 반영하고 한 번 더 마킹한다', async () => {
    const h = setupFamily(READY)
    afterPromote(h, async () => {
      h.run(MEMBERS, 'a')
      await settle()
      expect(h.mirrorOf('a')).toEqual({ id: 1 })
    })
    await runToEnd(h)
    await settle()

    expect([h.goldOf(), h.goldOf('a')]).toEqual([50_000, 100_500])
    expect(h.marks).toEqual([
      { kind: 'dirty', id: 'a' },
      { kind: 'dirty', id: 'a' },
      { kind: 'relocating', id: SELF },
    ])
  })

  it('되돌리기 전에 대상 쪽 정리가 거울을 켰으면 되돌린 뒤 다시 끈다', async () => {
    const h = setupFamily({
      ...READY,
      beforeWrite: async (method) => {
        if (method === 'promoteApplicant') h.patchLive(SELF, { gold: 0 })
        if (method !== 'demoteMember') return
        h.run(MEMBERS, 'a')
        await settle()
        expect(h.mirrorOf('a')).toEqual({ id: 1 })
      },
    })
    await runToEnd(h)
    await settle()

    expect(h.memberships.get('a')).toEqual(APPLICATION)
    expect(h.mirrorOf('a')).toBeNull()
    expect(h.eventsTo()).toEqual([ruleError(FAMILY_TEXT.approveShortOfGold)])
    // 거울 켜기와 끄기 — 끈 값도 저장된다.
    expect(h.marks).toEqual([
      { kind: 'dirty', id: 'a' },
      { kind: 'dirty', id: 'a' },
    ])
    expect(h.goldOf('a')).toBe(500)
  })
  it('대상 쪽 정리가 올린 행을 읽은 채 되돌리기와 겹쳐도 거울은 꺼진다', async () => {
    const h = setupFamily(READY)
    let release = (): void => undefined
    afterPromote(h, async () => {
      h.patchLive(SELF, { gold: 0 })
      release = holdOnce(h.store, 'getFamily')
      h.run(MEMBERS, 'a')
      await settle()
    })
    const demote = h.store.demoteMember
    vi.spyOn(h.store, 'demoteMember').mockImplementationOnce(async (...args) => {
      const demoted = await demote(...args)
      release()
      return demoted
    })
    await runToEnd(h)
    await settle()

    expect(h.memberships.get('a')).toEqual(APPLICATION)
    expect(h.mirrorOf('a')).toBeNull()
  })

  it('되돌리는 사이 신청 행이 지워졌으면 행도 거울도 없이 끝난다', async () => {
    const h = setupFamily({
      ...READY,
      beforeWrite: (method) => {
        if (method === 'promoteApplicant') h.patchLive(SELF, { gold: 0 })
        else h.memberships.delete('a')
      },
    })
    await runToEnd(h)

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.approveShortOfGold) }])
    expect(h.memberships.has('a')).toBe(false)
    expect([h.mirrorOf('a'), h.goldOf('a'), h.marks]).toEqual([null, 500, []])
  })

  it('되돌리기 쓰기가 던지면 내부 오류로 답하고 금화를 옮기지 않는다', async () => {
    const h = setupFamily({
      ...READY,
      beforeWrite: (method) => {
        if (method === 'demoteMember') throw new Error('db boom')
        h.patchLive(SELF, { gold: 0 })
      },
    })
    await runToEnd(h)

    expect(h.eventsTo()).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'm1' }),
    ])
    expect([h.goldOf(), h.goldOf('a'), h.marks]).toEqual([0, 500, []])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })
})
