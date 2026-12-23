import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { createFamilyDirectory } from '../family/familyDirectory.js'
import type { FamilyStore } from '../family/familyStore.js'
import { startFamilyUpkeep } from './familyUpkeep.js'
import { membershipOf, setupFamily, type FamilySetupOptions } from './handlers/family.testutil.js'

/** 표 캐시와 소속 점검의 부팅 조립(family-sweep-recovery 스펙 §3.3). 두 타이머를 가짜 타이머로 본다. */

const INTERVAL_MS = 60_000
/** 거울은 켜져 있으나 소속 행이 없는 접속자. */
const LEFT_BEHIND = { others: [{ _id: 'a', name: '검객', family: { id: 1 } }] }

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function setup(options: FamilySetupOptions = {}) {
  const h = setupFamily({ self: null, families: [makeFamily()], ...options })
  // 가짜 저장소는 표의 읽기를 `calls`에 적지 않는다. 표가 적히는 메서드로 읽게 바꿔 점검의 읽기와 순서를 견준다.
  const store: FamilyStore = {
    ...h.store,
    directory: createFamilyDirectory(() => store.listFamilies()),
  }
  const warn = vi.fn()
  return {
    ...h,
    store,
    warn,
    start: () =>
      startFamilyUpkeep(
        {
          store,
          liveRegistry: h.liveRegistry,
          markCharacterDirty: h.deps.markCharacterDirty,
        },
        { warn },
      ),
    methods: () => h.calls.map(({ method }) => method),
  }
}

/** 부른 직후의 읽기나 한 차례를 끝까지 돌린다. */
const flush = () => vi.advanceTimersByTimeAsync(0)
const nextTurn = () => vi.advanceTimersByTimeAsync(INTERVAL_MS)

describe('시작', () => {
  it('표를 바로 한 번 읽고 점검은 바로 돌지 않으며 타이머를 둘 건다', async () => {
    const h = setup(LEFT_BEHIND)
    h.start()
    expect(vi.getTimerCount()).toBe(2)
    await flush()

    expect(h.methods()).toEqual(['listFamilies'])
    expect(h.store.directory.get(1)?.name).toBe('낭인')
    expect(h.mirrorOf('a')).toEqual({ id: 1 })
  })

  it('60초마다 표를 먼저 읽고 점검을 한 번 돌려 어긋난 접속자를 정리한다', async () => {
    const h = setup({
      others: [...LEFT_BEHIND.others, { _id: 'b', name: '도객', family: { id: 1 } }],
      memberships: [membershipOf('b')],
    })
    h.start()
    await nextTurn()

    expect(h.methods()).toEqual([
      'listFamilies',
      'listFamilies',
      'findMembershipsIn',
      'findMembership',
    ])
    expect([h.mirrorOf('a'), h.mirrorOf('b')]).toEqual([null, { id: 1 }])
    expect(h.marks).toEqual([{ kind: 'dirty', id: 'a' }])
    expect(h.warn).not.toHaveBeenCalled()
  })
})

describe('실패 기록', () => {
  const failure = new Error('db down')

  it('표를 읽지 못하면 기록하고 다음 차례에 다시 읽는다', async () => {
    const h = setup()
    vi.spyOn(h.store, 'listFamilies').mockRejectedValueOnce(failure)
    h.start()
    await flush()
    expect(h.warn.mock.calls).toEqual([[{ err: failure }, '패거리 표 갱신 실패']])

    await nextTurn()
    expect(h.store.directory.get(1)?.name).toBe('낭인')
    expect(h.warn).toHaveBeenCalledTimes(1)
  })

  it.each([
    { method: 'findMembershipsIn', target: { familyId: 1 } },
    { method: 'findMembership', target: { characterId: 'a' } },
  ] as const)('점검의 $method가 실패하면 대상과 함께 기록한다', async ({ method, target }) => {
    const h = setup(LEFT_BEHIND)
    vi.spyOn(h.store, method).mockRejectedValueOnce(failure)
    h.start()
    await nextTurn()

    expect(h.warn.mock.calls).toEqual([[{ err: failure, ...target }, '패거리 소속 점검 실패']])
  })

  it('건너뛴 차례는 대상 없이 기록한다', async () => {
    const h = setup(LEFT_BEHIND)
    vi.spyOn(h.store, 'findMembershipsIn').mockReturnValueOnce(new Promise(() => undefined))
    h.start()
    await nextTurn()
    await nextTurn()

    const skipped = new Error('앞 소속 점검이 끝나지 않아 이번 차례를 건너뛰었다')
    expect(h.warn.mock.calls).toStrictEqual([[{ err: skipped }, '패거리 소속 점검 실패']])
  })
})

describe('멈춤', () => {
  it('두 타이머를 모두 걷어 60초가 지나도 읽지 않고, 여러 번 불러도 안전하다', async () => {
    const h = setup(LEFT_BEHIND)
    const stop = h.start()
    await flush()
    stop()
    expect(vi.getTimerCount()).toBe(0)
    expect(stop).not.toThrow()

    await nextTurn()
    expect(h.methods()).toEqual(['listFamilies'])
    expect(h.mirrorOf('a')).toEqual({ id: 1 })
  })
})
