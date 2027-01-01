import { MongoNetworkError } from 'mongodb'
import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest'
import type { BankRepository } from '../repo/bankRepository.js'
import type { CharacterRepository } from '../repo/characterRepository.js'
import type { ObjectRepository } from '../repo/objectRepository.js'
import type { WorldRepository } from '../repo/worldRepository.js'
import { FakeClock } from '../util/clock.testutil.js'
import { NOOP_LOGGER } from './logger.js'
import { ManualTimers } from './manualTimers.testutil.js'
import { SaveEngine } from './saveEngine.js'

/** 시한이 없는 코드에서 끝나지 않을 수 있는 시험의 시간 상한(ms). */
const TEST_LIMIT_MS = 5_000

/** shutdown이 거는 포기 시한(ms). */
const DEADLINE_MS = 30_000

const C1 = { collection: 'characters', id: 'c1' } as const

/** 백그라운드 워커가 진행하도록 남은 microtask/macrotask를 비운다. */
const barrier = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** Promise가 끝났는지 관측하는 플래그를 단다. */
function track(promise: Promise<unknown>): { readonly done: boolean } {
  const state = { done: false }
  void promise.then(() => {
    state.done = true
  })
  return state
}

describe('SaveEngine — DB에 닿지 못하는 동안', { timeout: TEST_LIMIT_MS }, () => {
  let clock: FakeClock
  let timers: ManualTimers
  /** characters 쓰기 — 늘 DB에 닿지 못한다. */
  let charUpdate: Mock<(id: string, patch: unknown) => Promise<void>>
  let engine: SaveEngine

  beforeEach(() => {
    clock = new FakeClock()
    timers = new ManualTimers()
    charUpdate = vi.fn((_id: string, _patch: unknown) =>
      Promise.reject(new MongoNetworkError('연결 끊김')),
    )
    engine = new SaveEngine(
      { updateById: charUpdate } as unknown as CharacterRepository,
      {} as unknown as BankRepository,
      {} as unknown as WorldRepository,
      {} as unknown as ObjectRepository,
      NOOP_LOGGER,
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
    engine.start()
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
    expect(timers.activeDelays).toEqual([])

    handle.release()
    await barrier()
    expect(timers.activeDelays).toContain(DEADLINE_MS)
    timers.advance(DEADLINE_MS)
    await shutdown
    expect(engine.peekPending('characters', 'c1')).toBeUndefined()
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
