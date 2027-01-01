import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBankLane, type BankLane } from '../bank/bankLane.js'
import { createMemoryBoardStore } from '../board/boardStore.memory.testutil.js'
import { createFakeFamilyStore } from '../family/fakeFamilyStore.testutil.js'
import { createHouseDirectory } from '../house/houseDirectory.js'
import type { BankWiringInputs } from './bankDeps.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import {
  COMMAND_LANE_WAIT_MS,
  collectCommandLanes,
  waitForCommandLanes,
  type CommandLane,
} from './commandLanes.js'
import { fakeAdminSessions, fakeAdminStore } from './handlers/admin.testutil.js'
import { fakeFingerStore } from './handlers/finger.testutil.js'
import { setupMail } from './handlers/mail.testutil.js'
import { fakeMemoStore } from './handlers/memo.testutil.js'
import { fakeVoteStore } from './handlers/vote.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'

/** 명령 묶음의 레인 수집과 시간 제한 대기(shutdown-waits-for-commands 스펙 §3.2). */

vi.mock('../bank/bankLane.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../bank/bankLane.js')>()
  return { ...mod, createBankLane: vi.fn(mod.createBankLane) }
})

// 초대 명령은 명단 저장소와 집 표가 모두 있어야 등록된다.
type StoreKey = Extract<keyof CommandDepsWiring, `${string}Store` | 'houseDirectory'>
type AllStores = { readonly [K in StoreKey]-?: NonNullable<CommandDepsWiring[K]> }

/** 묶음이 받는 저장소 전부. 새 저장소가 생기면 타입 검사가 여기서 실패한다. */
function allStores(): AllStores {
  return {
    mailStore: setupMail().store,
    boardStore: createMemoryBoardStore().store,
    memoStore: fakeMemoStore(),
    fingerStore: fakeFingerStore(),
    adminStore: fakeAdminStore(),
    voteStore: fakeVoteStore(),
    familyStore: createFakeFamilyStore().store,
    houseInviteStore: { saveInvites: () => Promise.resolve() },
    houseDirectory: createHouseDirectory({
      loadResidents: () => Promise.resolve([]),
      loadInvites: () => Promise.resolve([]),
    }),
  }
}

function bankInputs(): BankWiringInputs {
  const unused = () => Promise.reject(new Error('부르지 않는다'))
  return {
    transactions: { deposit: unused, withdraw: unused, readBankGold: unused },
    bankAccounts: { findByOwner: unused, ensureForOwner: unused },
    openFence: unused,
    peekPending: () => undefined,
    markDirty: () => {},
    newBankAccountId: () => 'bank-new',
    findObjectsByOwner: unused,
    peekPendingObjects: () => [],
  }
}

function buildDeps(stores: Partial<AllStores>, bank?: BankWiringInputs) {
  const character = makeCharacter('char-1', 7)
  const { bundle } = makeBundle(new Map([[7, makeRoom(7)]]), character, stores)
  const wiring = createLiveWorldWiring(bundle)
  const sessions = fakeAdminSessions()
  return buildGameCommandDeps(wiring, wiring.liveWorldBinding, bank, undefined, sessions)
}

function isLane(value: object): value is BankLane {
  return (
    'submit' in value &&
    typeof value.submit === 'function' &&
    'isIdle' in value &&
    typeof value.isIdle === 'function'
  )
}

/** 값에서 닿는 레인 모양 객체를 이름에 기대지 않고 모두 찾는다. 월드 그래프의 순환은 방문 집합으로 막는다. */
function findLanes(root: unknown): Set<BankLane> {
  const found = new Set<BankLane>()
  const visited = new Set<object>()
  const pending: unknown[] = [root]
  while (pending.length > 0) {
    const value = pending.pop()
    if (typeof value !== 'object' || value === null || visited.has(value)) continue
    visited.add(value)
    if (isLane(value)) found.add(value)
    if (value instanceof Map) pending.push(...value.keys(), ...value.values())
    else if (value instanceof Set) pending.push(...value)
    pending.push(...Object.values<unknown>({ ...value }))
  }
  return found
}

describe('collectCommandLanes', () => {
  it('조립된 묶음에 실린 모든 레인을 한 번씩 모은다', () => {
    const stores = allStores()
    vi.mocked(createBankLane).mockClear()

    const deps = buildDeps(stores, bankInputs())
    const created = vi.mocked(createBankLane).mock.results.map((result) => result.value as BankLane)
    const collected = collectCommandLanes(deps)

    const found = findLanes(deps)
    expect(found.size).toBe(11)
    // 묶음의 값으로 닿지 않는 레인(클로저에 숨은 것)도 없다.
    expect(created).toHaveLength(found.size)
    expect(created.filter((lane) => !found.has(lane))).toEqual([])
    expect(collected).toHaveLength(found.size)
    // 레인은 구조가 같으므로 toEqual이 아니라 참조로 비교한다.
    const lanes = new Set(collected.map(({ lane }) => lane))
    expect(lanes.size).toBe(found.size)
    expect([...found].filter((lane) => !lanes.has(lane))).toEqual([])
    expect(new Set(collected.map(({ name }) => name)).size).toBe(found.size)
  })

  it('게시판 레인은 정보 명령과 같은 인스턴스다', () => {
    const deps = buildDeps(allStores())

    expect(deps?.board?.lane).toBeDefined()
    expect(deps?.info?.board?.lane).toBe(deps?.board?.lane)
  })

  it('이름이 가리키는 묶음의 레인을 싣는다', () => {
    const deps = buildDeps(allStores(), bankInputs())

    const byName = new Map(collectCommandLanes(deps).map(({ name, lane }) => [name, lane]))

    expect(byName.get('bank')).toBe(deps?.bank?.lane)
    expect(byName.get('mail')).toBe(deps?.mail?.lane)
    expect(byName.get('memo')).toBe(deps?.memo?.lane)
    expect(byName.get('board')).toBe(deps?.board?.lane)
    expect(byName.get('vote')).toBe(deps?.vote?.lane)
    expect(byName.get('finger')).toBe(deps?.finger?.lane)
    expect(byName.get('admin')).toBe(deps?.admin?.lane)
    expect(byName.get('familyPerson')).toBe(deps?.family?.personLane)
    expect(byName.get('family')).toBe(deps?.family?.lane)
    expect(byName.get('marriageLookup')).toBe(deps?.marriage?.lookupLane)
    expect(byName.get('house')).toBe(deps?.house?.lane)
  })

  it('저장소가 없는 묶음과 없는 묶음은 빈 목록이다', () => {
    expect(collectCommandLanes(buildDeps({}))).toEqual([])
    expect(collectCommandLanes({})).toEqual([])
    expect(collectCommandLanes(undefined)).toEqual([])
  })
})

describe('waitForCommandLanes', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const never = () => new Promise<void>(() => {})
  const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

  function setup() {
    const front = createBankLane({ onTaskError: vi.fn() })
    const back = createBankLane({ onTaskError: vi.fn() })
    const lanes: CommandLane[] = [
      { name: 'front', lane: front },
      { name: 'back', lane: back },
    ]
    const logger = { warn: vi.fn() }
    const start = () => {
      const done = vi.fn()
      const failed = vi.fn()
      void waitForCommandLanes(lanes, { timeoutMs: COMMAND_LANE_WAIT_MS, logger }).then(
        done,
        failed,
      )
      return { done, failed }
    }
    return { front, back, lanes, logger, start }
  }

  it('시간 제한은 5초다', () => {
    expect(COMMAND_LANE_WAIT_MS).toBe(5_000)
  })

  it('모두 비면 경고와 타이머를 남기지 않고 끝난다', async () => {
    const { logger, start } = setup()

    const { done } = start()
    await vi.advanceTimersByTimeAsync(0)

    expect(done).toHaveBeenCalledTimes(1)
    expect(logger.warn).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('작업이 끝난 뒤에 끝나고 타이머를 남기지 않는다', async () => {
    const { front, back, logger, start } = setup()
    front.submit('c1', () => after(100))
    back.submit('c2', () => after(300))

    const { done } = start()
    await vi.advanceTimersByTimeAsync(299)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(done).toHaveBeenCalledTimes(1)
    expect(logger.warn).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    ['앞 레인의 작업이 뒤 레인에', 'front', 'back'],
    ['뒤 레인의 작업이 앞 레인에', 'back', 'front'],
  ] as const)('%s 작업을 넣어도 모두 끝난 뒤에 끝난다', async (_, from, to) => {
    const h = setup()
    h[from].submit('c1', async () => {
      await after(100)
      h[to].submit('1', () => after(200))
    })

    const { done } = h.start()
    await vi.advanceTimersByTimeAsync(299)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(done).toHaveBeenCalledTimes(1)
    expect(h.logger.warn).not.toHaveBeenCalled()
  })

  it('5초가 지나면 남은 레인의 이름과 수를 경고 한 번에 담고 끝난다', async () => {
    const { front, back, logger, start } = setup()
    front.submit('c1', never)
    front.submit('c1', never)
    front.submit('c2', never)
    back.submit('c3', never)

    const { done } = start()
    await vi.advanceTimersByTimeAsync(COMMAND_LANE_WAIT_MS - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(done).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      {
        timeoutMs: COMMAND_LANE_WAIT_MS,
        lanes: [
          { name: 'front', activeCount: 2 },
          { name: 'back', activeCount: 1 },
        ],
      },
      expect.any(String),
    )
  })

  it('첫 확인이 끝난 뒤 다시 채워진 레인도 경고에 들고 빈 레인은 들지 않는다', async () => {
    const { front, back, logger, start } = setup()
    back.submit('c1', async () => {
      await after(100)
      front.submit('1', never)
    })

    const { done } = start()
    await vi.advanceTimersByTimeAsync(COMMAND_LANE_WAIT_MS)

    expect(done).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      { timeoutMs: COMMAND_LANE_WAIT_MS, lanes: [{ name: 'front', activeCount: 1 }] },
      expect.any(String),
    )
  })

  it('시간이 지난 뒤에는 레인을 더 보지 않는다', async () => {
    const { front, back, logger, start } = setup()
    back.submit('c1', never)
    front.submit('c1', () => after(COMMAND_LANE_WAIT_MS + 100))
    const whenIdle = vi.spyOn(front, 'whenIdle')
    const activeCount = vi.spyOn(front, 'activeCount')
    start()
    await vi.advanceTimersByTimeAsync(COMMAND_LANE_WAIT_MS)
    const seen = [whenIdle.mock.calls.length, activeCount.mock.calls.length]

    await vi.advanceTimersByTimeAsync(COMMAND_LANE_WAIT_MS)

    expect(seen[0]).toBeGreaterThan(0)
    expect([whenIdle.mock.calls.length, activeCount.mock.calls.length]).toEqual(seen)
    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('로거가 던져도 거부하지 않는다', async () => {
    const { front, logger, start } = setup()
    logger.warn.mockImplementation(() => {
      throw new Error('logger')
    })
    front.submit('c1', never)

    const { done, failed } = start()
    await vi.advanceTimersByTimeAsync(COMMAND_LANE_WAIT_MS)

    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(done).toHaveBeenCalledTimes(1)
    expect(failed).not.toHaveBeenCalled()
  })

  it('레인이 던지면 같은 오류를 전달하고 타이머를 남기지 않는다', async () => {
    const { back, logger, start } = setup()
    const error = new Error('lane')
    back.submit('c1', never)
    vi.spyOn(back, 'whenIdle').mockRejectedValue(error)

    const { done, failed } = start()
    await vi.advanceTimersByTimeAsync(0)

    expect(failed).toHaveBeenCalledExactlyOnceWith(error)
    expect(done).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
