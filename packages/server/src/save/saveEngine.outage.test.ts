import { MongoNetworkError } from 'mongodb'
import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest'
import type { BankRepository } from '../repo/bankRepository.js'
import type { CharacterRepository } from '../repo/characterRepository.js'
import type { ObjectRepository } from '../repo/objectRepository.js'
import type { WorldRepository } from '../repo/worldRepository.js'
import { FakeClock } from '../util/clock.testutil.js'
import { track } from './asyncWriteQueueHarness.testutil.js'
import { NOOP_LOGGER, type SaveLogger } from './logger.js'
import { ManualTimers } from './manualTimers.testutil.js'
import { SaveEngine } from './saveEngine.js'

/** 시한이 없는 코드에서 끝나지 않을 수 있는 시험의 시간 상한(ms). */
const TEST_LIMIT_MS = 5_000

/** shutdown이 거는 포기 시한(ms). */
const DEADLINE_MS = 30_000

/** shutdown이 열린 fence의 해제를 기다리는 상한(ms). */
const FENCE_WAIT_MS = 5_000

/** 시한이 지난 뒤 쓰기 하나를 기다리는 상한(ms). */
const WRITE_LIMIT_MS = 10_000

const C1 = { collection: 'characters', id: 'c1' } as const
/** id에 구분자가 든 키 — 로그의 두 값이 `collection:id` 문자열을 쪼갠 값이 아님을 본다. */
const C2_COLON = { collection: 'characters', id: 'c:2' } as const
const B1 = { collection: 'bankAccounts', id: 'b1' } as const

/** 백그라운드 워커가 진행하도록 남은 microtask/macrotask를 비운다. */
const barrier = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('SaveEngine — DB에 닿지 못하는 동안', { timeout: TEST_LIMIT_MS }, () => {
  let clock: FakeClock
  let timers: ManualTimers
  /** characters 쓰기 — 늘 DB에 닿지 못한다. */
  let charUpdate: Mock<(id: string, patch: unknown) => Promise<void>>
  let engine: SaveEngine

  function makeEngine(logger: SaveLogger): SaveEngine {
    const created = new SaveEngine(
      { updateById: charUpdate } as unknown as CharacterRepository,
      {} as unknown as BankRepository,
      {} as unknown as WorldRepository,
      {} as unknown as ObjectRepository,
      logger,
      {
        clock,
        queueOptions: {
          capacity: 1,
          sleep: () => Promise.resolve(),
          now: timers.now,
          startTimer: timers.startTimer,
        },
      },
    )
    created.start()
    return created
  }

  beforeEach(() => {
    clock = new FakeClock()
    timers = new ManualTimers()
    charUpdate = vi.fn((_id: string, _patch: unknown) =>
      Promise.reject(new MongoNetworkError('연결 끊김')),
    )
    engine = makeEngine(NOOP_LOGGER)
  })

  /** c1을 주기 flush로 내보내 첫 시도가 실패하고 쉬는 데까지 간다. */
  async function stallOnC1(): Promise<void> {
    engine.markDirty('characters', 'c1', { gold: 1 })
    clock.tick()
    await barrier()
    expect(charUpdate.mock.calls).toEqual([['c1', { gold: 1 }]])
    expect(timers.activeDelays).toEqual([1_000])
  }

  it('shutdown은 막힌 flush 앞에서 30초 시한을 걸고, 지나면 남은 저장을 버리고 끝난다', async () => {
    const ids = ['c1', 'c2', 'c3']
    for (const id of ids) engine.markDirty('characters', id, { gold: 1 })
    const shutdown = engine.shutdown()
    const state = track(shutdown)
    await barrier()
    // capacity 1이라 셋째 키의 수락이 막혀 flush가 아직 끝나지 않았다.
    expect(timers.activeDelays).toContain(DEADLINE_MS)

    timers.advance(DEADLINE_MS - 1)
    await barrier()
    expect(state.done).toBe(false)
    expect(engine.peekPending('characters', 'c3')).toEqual({ gold: 1 })

    timers.advance(1)
    await shutdown
    expect(ids.map((id) => engine.peekPending('characters', id))).toEqual([
      undefined,
      undefined,
      undefined,
    ])
    expect(timers.activeDelays).toEqual([])
  })

  it('shutdown은 열린 fence를 기다리는 동안 시한을 걸지 않고 해제한 뒤에 건다', async () => {
    const handle = await engine.openFence([C1])
    engine.markDirty('characters', 'c1', { gold: 1 })
    const shutdown = engine.shutdown()
    await barrier()
    expect(timers.activeDelays).not.toContain(DEADLINE_MS)

    handle.release()
    await barrier()
    expect(timers.activeDelays).toContain(DEADLINE_MS)
    timers.advance(DEADLINE_MS)
    await shutdown
    expect(engine.peekPending('characters', 'c1')).toBeUndefined()
  })

  describe('fence 해제를 기다리는 상한', () => {
    let logError: Mock<SaveLogger['error']>

    beforeEach(() => {
      charUpdate.mockResolvedValue(undefined)
      logError = vi.fn<SaveLogger['error']>()
      engine = makeEngine({ error: logError, info: () => undefined })
    })

    /** 로그마다 담긴 내용(남긴 순서). */
    const loggedKeys = (): unknown[] => logError.mock.calls.map(([context]) => context)

    it('5초가 지나면 열린 키를 로그에 남기고, 그 키를 쓰지 않은 채 다른 키를 쓰고 끝난다', async () => {
      await engine.openFence([C1])
      engine.markDirty('characters', 'c1', { gold: 1 })
      engine.markDirty('characters', 'c3', { gold: 3 })
      const shutdown = engine.shutdown()
      const state = track(shutdown)
      expect(timers.activeDelays).toEqual([FENCE_WAIT_MS])

      timers.advance(FENCE_WAIT_MS - 1)
      await barrier()
      expect(state.done).toBe(false)
      expect(logError).not.toHaveBeenCalled()
      expect(charUpdate).not.toHaveBeenCalled()
      expect(timers.activeDelays).not.toContain(DEADLINE_MS)

      timers.advance(1)
      expect(loggedKeys()).toEqual([C1])
      expect(logError.mock.calls[0]?.[1]).toContain('은행 작업이 끝나지 않아')
      await shutdown
      expect(charUpdate.mock.calls).toEqual([['c3', { gold: 3 }]])
      expect(engine.peekPending('characters', 'c1')).toEqual({ gold: 1 })
      expect(timers.activeDelays).toEqual([])
    })

    it('그때 열려 있는 키마다 한 줄씩 남기고, 먼저 풀린 키는 남기지 않는다', async () => {
      const released = await engine.openFence([{ collection: 'characters', id: 'c3' }])
      await engine.openFence([C2_COLON, B1])
      const state = track(engine.shutdown())
      timers.advance(FENCE_WAIT_MS - 1)
      released.release()
      await barrier()
      expect(state.done).toBe(false)

      timers.advance(1)
      await barrier()
      expect(loggedKeys()).toEqual([C2_COLON, B1])
      expect(state.done).toBe(true)
    })

    it('5초 전에 모두 풀리면 타이머를 지우고, 로그 없이 보류했던 변경을 쓴다', async () => {
      const handle = await engine.openFence([C1])
      engine.markDirty('characters', 'c1', { gold: 1 })
      const shutdown = engine.shutdown()
      timers.advance(FENCE_WAIT_MS - 1)
      expect(timers.activeDelays).toEqual([FENCE_WAIT_MS])

      handle.release()
      await shutdown
      expect(timers.activeDelays).toEqual([])
      expect(charUpdate.mock.calls).toEqual([['c1', { gold: 1 }]])
      expect(logError).not.toHaveBeenCalled()
    })

    it('열린 fence가 없으면 5초 타이머 없이 flush에 동기로 들어간다', async () => {
      engine.markDirty('characters', 'c1', { gold: 1 })
      const shutdown = engine.shutdown()
      // await 전인데 포기 시한만 걸려 있고 변경은 이미 큐로 넘어갔다.
      expect(timers.activeDelays).toEqual([DEADLINE_MS])
      expect(engine.waitingCount + charUpdate.mock.calls.length).toBe(1)
      await shutdown
      expect(timers.activeDelays).toEqual([])
    })

    it('logger가 던져도 남은 키의 로그를 시도하고 끝난다', async () => {
      logError.mockImplementation(() => {
        throw new Error('logger 고장')
      })
      await engine.openFence([C1, B1])
      const state = track(engine.shutdown())
      timers.advance(FENCE_WAIT_MS)
      await barrier()

      expect(loggedKeys()).toEqual([C1, B1])
      expect(state.done).toBe(true)
    })
  })

  it('풀리지 않는 fence와 답하지 않는 쓰기가 함께 있어도 shutdown은 45초에 끝난다', async () => {
    charUpdate.mockReturnValue(new Promise<void>(() => undefined))
    await engine.openFence([C2_COLON])
    const ids = ['c1', 'c3', 'c4']
    for (const id of ids) engine.markDirty('characters', id, { gold: 1 })
    const state = track(engine.shutdown())
    for (const ms of [FENCE_WAIT_MS, DEADLINE_MS, WRITE_LIMIT_MS - 1]) {
      timers.advance(ms)
      await barrier()
    }
    expect(timers.now()).toBe(44_999)
    expect(state.done).toBe(false)

    timers.advance(1)
    await barrier()
    expect(state.done).toBe(true)
    expect(charUpdate).toHaveBeenCalledTimes(1)
    for (const id of ids) expect(engine.peekPending('characters', id)).toBeUndefined()
    expect(timers.activeDelays).toEqual([])
  })

  it('기다리는 중 openFence가 시계를 옮기지 않아도 열린다', async () => {
    await stallOnC1()
    const handle = await engine.openFence([C1])

    expect(timers.now()).toBe(0)
    expect(engine.peekPending('characters', 'c1')).toBeUndefined()
    handle.release()
  })

  it('기다리는 중 saveNow가 시계를 옮기지 않아도 자기 쓰기로 넘어간다', async () => {
    await stallOnC1()
    charUpdate.mockResolvedValue(undefined)
    await engine.saveNow('characters', 'c1', { gold: 2 }, '시험')
    expect(timers.now()).toBe(0)

    // 쉬기가 끝나도 옛 내용을 다시 쓰지 않는다.
    timers.advance(1_000)
    await barrier()
    expect(charUpdate.mock.calls).toEqual([
      ['c1', { gold: 1 }],
      ['c1', { gold: 2 }],
    ])
  })

  it('기다리는 중 peekPending이 돌려놓은 내용을 준다', async () => {
    await stallOnC1()
    expect(engine.peekPending('characters', 'c1')).toEqual({ gold: 1 })
  })

  it('waitingCount는 큐에 든 저장과 자리를 기다리는 저장을 더하고, DB가 살아나면 0이 된다', async () => {
    for (const id of ['c1', 'c2', 'c3']) engine.markDirty('characters', id, { gold: 1 })
    // 다음 주기를 기다리는 변경은 세지 않는다.
    expect(engine.waitingCount).toBe(0)

    clock.tick()
    await barrier()
    // capacity가 1이라 한쪽만 세면 셋이 되지 않는다.
    expect(engine.waitingCount).toBe(3)

    charUpdate.mockResolvedValue(undefined)
    timers.advance(1_000)
    await barrier()
    expect(engine.waitingCount).toBe(0)
  })

  it('waitingCount는 지금 쓰고 있는 저장을 세지 않는다', async () => {
    charUpdate.mockReturnValue(new Promise<void>(() => undefined))
    engine.markDirty('characters', 'c1', { gold: 1 })
    clock.tick()
    await barrier()

    expect(charUpdate).toHaveBeenCalledTimes(1)
    expect(engine.waitingCount).toBe(0)
  })
})
