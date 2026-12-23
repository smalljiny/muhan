import { afterEach, describe, expect, it, vi } from 'vitest'
import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import type { FamilyMembership } from '../../repo/familyRepository.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import {
  afterWrite,
  membershipOf,
  NOW_DATE,
  setupFamily,
  type FamilyMark,
  type FamilySetupOptions,
} from './family.testutil.js'
import { SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/**
 * 허가와 탈퇴가 어긋난 상태를 남기지 않는지 본다(family-membership-hardening 스펙 §3.7) — 신청 행을 올린 뒤
 * 해체·탈퇴·읽기 실패가 끼어든 허가와, 능력치 이벤트를 만들지 못한 허가·탈퇴. 두목은 `가람`(SELF), 신청자는
 * `Alice`(a)이고 가입보조금은 10만 냥, 탈퇴비는 20만 냥이다.
 */

vi.mock('../characterStatsEvent.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../characterStatsEvent.js')>()
  return { ...actual, characterStatsEvent: vi.fn(actual.characterStatsEvent) }
})

const APPROVE: ClientCommand = { type: 'family:approve', id: 'm1', target: 'Alice' }
const LEAVE: ClientCommand = { type: 'family:leave', id: 'm2' }
const MEMBERS: ClientCommand = { type: 'family:members' }

const FAMILY = makeFamily({ subsidyUnits: 10 })
const DISSOLVED = { ...FAMILY, dissolved: true }
const APPLICATION = membershipOf('a', 'applicant', 1, 2)
const PROMOTED: FamilyMembership = { ...APPLICATION, status: 'member', since: NOW_DATE }
const READY = {
  families: [FAMILY],
  self: { name: '가람', gold: 150_000, family: { id: 1 } },
  others: [{ _id: 'a', name: 'Alice', gold: 300_000 }],
  memberships: [membershipOf(SELF), APPLICATION],
}
const NOT_APPLICANT = ruleError(FAMILY_TEXT.approveNotApplicant)
const INTERNAL: unknown = expect.objectContaining({
  type: 'error',
  code: 'internal',
  correlationId: 'm1',
})
const DIRTY_ALICE: FamilyMark = { kind: 'dirty', id: 'a' }

type Harness = ReturnType<typeof setupFamily>

/** 신청 행을 올린 직후 `work`를 끼우고 허가를 끝까지 돌린다. */
async function approveWhile(
  work: (h: Harness) => void | Promise<void>,
  options: FamilySetupOptions = {},
): Promise<Harness> {
  const h = setupFamily({ ...READY, ...options })
  afterWrite(h.store, 'promoteApplicant', () => work(h))
  expect(h.run(APPROVE)).toEqual([])
  await settle()
  await settle()
  return h
}

/** 허가가 대상의 소속 행을 다시 읽은 뒤, 그 값이 허가에 돌아가기 전에 `work`를 끼운다. */
const duringReread =
  (work: (h: Harness) => void | Promise<void>) =>
  (h: Harness): void => {
    const original = h.store.findMembership
    vi.spyOn(h.store, 'findMembership').mockImplementationOnce(async (id) => {
      const row = await original(id)
      await work(h)
      return row
    })
  }

/** 명령 하나를 대상이 보내 끝까지 돌린다. */
async function runAsTarget(h: Harness, command: ClientCommand): Promise<void> {
  expect(h.run(command, 'a')).toEqual([])
  await settle()
}

/** 두 사람의 금화·거울, 마킹, 대상의 소속 행을 한 번에 본다. */
function expectState(
  h: Harness,
  expected: {
    readonly gold: readonly [boss: number, target: number]
    readonly mirror: { readonly id: number } | null
    readonly marks: readonly FamilyMark[]
    readonly row: FamilyMembership | undefined
  },
): void {
  expect({
    gold: [h.goldOf(), h.goldOf('a')],
    bossMirror: h.mirrorOf(),
    mirror: h.mirrorOf('a'),
    marks: h.marks,
    bossRow: h.memberships.get(SELF),
    row: h.memberships.get('a'),
  }).toEqual({ ...expected, bossMirror: { id: 1 }, bossRow: membershipOf(SELF) })
}

/** 허가가 아무것도 바꾸지 않은 상태에 남은 행만 다르다. */
const untouched = (row: FamilyMembership | undefined) =>
  ({ gold: [150_000, 300_000], mirror: null, marks: [], row }) as const

const callsOf = (h: Harness, method: string) => h.calls.filter((call) => call.method === method)

const boom = (message: string) => () => {
  throw new Error(message)
}

const loggedErrors = (h: Harness): unknown[] => h.logError.mock.calls.map(([fields]) => fields)

afterEach(() => {
  vi.clearAllMocks()
})

describe('family:approve — 행을 올린 뒤 소속이 없어졌다', () => {
  it.each<[string, (h: Harness) => void]>([
    ['해체됐으면', (h) => void h.families.set(1, DISSOLVED)],
    ['없어졌으면', (h) => void h.families.delete(1)],
    [
      '해체되면서 행까지 지워졌으면',
      (h) => {
        h.families.set(1, DISSOLVED)
        h.memberships.delete('a')
      },
    ],
  ])('패거리가 %s 올린 행을 지우고 신청자가 아니라고 거부한다', async (_name, dissolve) => {
    const h = await approveWhile(dissolve)

    expect(h.sent).toEqual([{ to: SELF, event: NOT_APPLICANT }])
    expectState(h, untouched(undefined))
    expect(callsOf(h, 'demoteMember')).toEqual([])
  })

  it('해체되기 전에 대상 쪽 정리가 켠 거울은 금화를 옮기지 않고 끈다', async () => {
    const h = await approveWhile(async (h) => {
      await runAsTarget(h, MEMBERS)
      expect(h.mirrorOf('a')).toEqual({ id: 1 })
      h.families.set(1, DISSOLVED)
    })

    expect(h.eventsTo()).toEqual([NOT_APPLICANT])
    expectState(h, { ...untouched(undefined), marks: [DIRTY_ALICE, DIRTY_ALICE] })
  })

  it('해체되고 대상도 나갔으면 남은 행을 지운다', async () => {
    const h = await approveWhile((h) => {
      h.families.set(1, DISSOLVED)
      h.liveRegistry.remove('a')
    })

    expect(h.sent).toEqual([{ to: SELF, event: NOT_APPLICANT }])
    expect(h.memberships.has('a')).toBe(false)
    expect([h.goldOf(), h.marks]).toEqual([150_000, []])
  })

  it.each<[string, (h: Harness) => void | Promise<void>]>([
    ['다시 읽기 전에', (h) => runAsTarget(h, LEAVE)],
    ['다시 읽는 사이에', duringReread((h) => runAsTarget(h, LEAVE))],
  ])('대상이 %s 탈퇴비를 내고 나갔으면 보조금을 옮기지 않는다', async (_name, work) => {
    const h = await approveWhile(work)

    expect(h.eventsTo('a')).toContainEqual({
      type: 'family:result',
      result: { kind: 'left', gold: 100_000 },
    })
    expect(h.eventsTo().at(-1)).toEqual(NOT_APPLICANT)
    // 탈퇴가 지운 한 번뿐이다 — 허가는 이미 없는 행을 다시 지우지 않는다.
    expect(callsOf(h, 'removeMember')).toHaveLength(1)
    // 마킹 둘은 대상의 정리가 거울을 켠 것과 탈퇴가 끈 것이다.
    expectState(h, {
      gold: [150_000, 100_000],
      mirror: null,
      marks: [DIRTY_ALICE, DIRTY_ALICE],
      row: undefined,
    })
  })
})

describe('family:approve — 다시 읽기', () => {
  it.each(['findMembership', 'getFamily'] as const)(
    '%s 읽기가 실패하면 신청 시각까지 되돌리고 내부 오류로 답한다',
    async (method) => {
      const h = await approveWhile((h) => {
        vi.spyOn(h.store, method).mockRejectedValueOnce(new Error('read boom'))
      })

      expect(h.sent).toEqual([{ to: SELF, event: INTERNAL }])
      expectState(h, untouched(APPLICATION))
    },
  )

  it('되돌리기까지 실패해도 원래 오류와 되돌릴 행을 함께 남긴다', async () => {
    const h = await approveWhile((h) => {
      vi.spyOn(h.store, 'getFamily').mockRejectedValueOnce(new Error('read boom'))
      vi.spyOn(h.store, 'demoteMember').mockRejectedValueOnce(new Error('undo boom'))
    })

    expect(h.sent).toEqual([{ to: SELF, event: INTERNAL }])
    expectState(h, untouched(PROMOTED))
    expect(loggedErrors(h)).toContainEqual(expect.objectContaining(APPLICATION))
    expect(loggedErrors(h).at(-1)).toMatchObject({ err: { message: 'read boom' } })
    // 거울이 꺼진 채 패거리원 행이 남았으므로 주기 점검이 찾을 수 있어야 한다.
    expect(h.store.tracker.isUnverified('a')).toBe(true)
  })

  it('소속 판만 오르고 행이 그대로면 다시 읽어 허가한다', async () => {
    const h = await approveWhile(
      duringReread(async (h) => {
        // 이미 있는 행이라 실패하는 쓰기다.
        expect(await h.store.restoreMember('a', 1, NOW_DATE)).toBe(false)
      }),
    )

    expect(callsOf(h, 'findMembership').filter(({ args }) => args[0] === 'a')).toHaveLength(2)
    expect(h.eventsTo()[0]).toEqual({
      type: 'family:result',
      result: { kind: 'approved', name: 'Alice' },
    } satisfies ServerEvent)
    expectState(h, {
      gold: [50_000, 400_000],
      mirror: { id: 1 },
      marks: [DIRTY_ALICE, { kind: 'relocating', id: SELF }],
      row: PROMOTED,
    })
  })

  it('읽을 때마다 소속 판이 바뀌면 5번 읽고 신청으로 되돌린 뒤 내부 오류로 답한다', async () => {
    let reads = 0
    const h = await approveWhile((h) => {
      const original = h.store.findMembership
      vi.spyOn(h.store, 'findMembership').mockImplementation(async (id) => {
        const row = await original(id)
        // 되돌린 뒤의 정리는 안정된 판을 읽는다.
        if (h.memberships.get('a')?.status === 'member') {
          reads += 1
          h.store.tracker.bumpRevision('a')
        }
        return row
      })
    })

    expect(reads).toBe(5)
    expect(h.sent).toEqual([{ to: SELF, event: INTERNAL }])
    expectState(h, untouched(APPLICATION))
  })

  it('다시 읽는 사이 받는 쪽 소지금이 늘어 상한을 넘으면 되돌리고 거부한다', async () => {
    const full = Number.MAX_SAFE_INTEGER - 99_999
    const h = await approveWhile(duringReread((h) => h.patchLive('a', { gold: full })))

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.approveTargetGoldFull) }])
    expectState(h, { ...untouched(APPLICATION), gold: [150_000, full] })
  })

  it('다시 읽는 사이 두목의 소지금이 모자라지면 되돌리고 거부한다', async () => {
    const h = await approveWhile(duringReread((h) => h.patchLive(SELF, { gold: 99_999 })))

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.approveShortOfGold) }])
    expectState(h, { ...untouched(APPLICATION), gold: [99_999, 300_000] })
  })

  it('다시 읽는 사이 대상이 나가면 되돌리고 거부한다', async () => {
    const h = await approveWhile(duringReread((h) => void h.liveRegistry.remove('a')))

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.targetNotOnline) }])
    expect(h.memberships.get('a')).toEqual(APPLICATION)
    expect([h.goldOf(), h.marks]).toEqual([150_000, []])
  })
})

describe('family:approve — 만들기와 등록', () => {
  it.each([
    ['첫째', 0],
    ['둘째', 1],
  ])('%s 능력치 이벤트를 만들다 던지면 되돌리고 내부 오류로 답한다', async (_name, passed) => {
    const real = vi.mocked(characterStatsEvent).getMockImplementation()
    if (real === undefined) throw new Error('실제 함수를 감싸지 않았다')
    const h = await approveWhile(() => {
      for (let i = 0; i < passed; i += 1)
        vi.mocked(characterStatsEvent).mockImplementationOnce(real)
      vi.mocked(characterStatsEvent).mockImplementationOnce(boom('stats boom'))
    })

    expect(characterStatsEvent).toHaveBeenCalledTimes(passed + 1)
    expect(h.sent).toEqual([{ to: SELF, event: INTERNAL }])
    expectState(h, untouched(APPLICATION))
  })

  it.each<[string, 'markCharacterDirty' | 'markCharacterDirtyRelocating', FamilyMark[]]>([
    ['받는 쪽', 'markCharacterDirty', []],
    ['두목', 'markCharacterDirtyRelocating', [DIRTY_ALICE]],
  ])('%s 마킹이 던져도 두 사람의 금화와 행이 함께 바뀐 채다', async (_name, mark, marks) => {
    const h = await approveWhile((h) => {
      vi.spyOn(h.deps, mark).mockImplementationOnce(boom('mark boom'))
    })

    expect(h.sent).toEqual([{ to: SELF, event: INTERNAL }])
    expectState(h, {
      gold: [50_000, 400_000],
      mirror: { id: 1 },
      marks,
      row: PROMOTED,
    })
  })
})

describe('family:leave — 능력치 이벤트를 만들지 못했다', () => {
  const JOINED = membershipOf('a', 'member', 1, 2)
  const MEMBER = {
    ...READY,
    others: [{ _id: 'a', name: 'Alice', gold: 300_000, family: { id: 1 } }],
    memberships: [membershipOf(SELF), JOINED],
  }
  const LEAVE_INTERNAL: unknown = expect.objectContaining({ code: 'internal', correlationId: 'm2' })

  it('금화를 빼지 않고 가입 시각까지 되살린다', async () => {
    const h = setupFamily(MEMBER)
    vi.mocked(characterStatsEvent).mockImplementationOnce(boom('stats boom'))
    await runAsTarget(h, LEAVE)

    expect(h.sent).toEqual([{ to: 'a', event: LEAVE_INTERNAL }])
    expectState(h, { ...untouched(JOINED), mirror: { id: 1 } })
  })

  it('되살리기까지 실패해도 원래 오류와 되살릴 행을 함께 남긴다', async () => {
    const h = setupFamily(MEMBER)
    vi.mocked(characterStatsEvent).mockImplementationOnce(boom('stats boom'))
    vi.spyOn(h.store, 'restoreMember').mockRejectedValueOnce(new Error('undo boom'))
    await runAsTarget(h, LEAVE)

    expect(h.sent).toEqual([{ to: 'a', event: LEAVE_INTERNAL }])
    expectState(h, { ...untouched(undefined), mirror: { id: 1 } })
    expect(loggedErrors(h)).toContainEqual(expect.objectContaining(JOINED))
    expect(loggedErrors(h).at(-1)).toMatchObject({ err: { message: 'stats boom' } })
  })
})
