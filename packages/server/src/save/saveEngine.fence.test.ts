import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest'
import type { CharacterRepository } from '../repo/characterRepository.js'
import type { BankRepository } from '../repo/bankRepository.js'
import type { WorldRepository } from '../repo/worldRepository.js'
import type { ObjectRepository } from '../repo/objectRepository.js'
import { NOOP_LOGGER } from './logger.js'
import { SaveEngine } from './saveEngine.js'
import { FenceAlreadyOpenError, SaveEngineShuttingDownError } from './keyFence.js'
import type { DirtyEntry } from './dirtyTracker.js'
import type { AsyncWriteQueue, WriteOutcome } from './asyncWriteQueue.js'
import { FakeClock } from '../util/clock.testutil.js'

/** 백그라운드 워커가 진행하도록 남은 microtask/macrotask를 비운다. */
const barrier = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** 즉시 resolve하는 backoff sleep(비결정적 타이밍 제거). */
const immediate = (): Promise<void> => Promise.resolve()

/** 게이트 — 지연 어댑터가 돌려줄 Promise와 그것을 여는 함수. */
function gate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void
  const promise = new Promise<void>((resolve) => {
    open = resolve
  })
  return { promise, open }
}

/** Promise가 settle됐는지 관측하는 플래그를 단다. */
function track<T>(promise: Promise<T>): { readonly done: boolean } {
  const state = { done: false }
  void promise.then(() => {
    state.done = true
  })
  return state
}

const C1 = { collection: 'characters', id: 'c1' } as const
const C2 = { collection: 'characters', id: 'c2' } as const
const B1 = { collection: 'bankAccounts', id: 'b1' } as const

describe('SaveEngine 키 fence', () => {
  let clock: FakeClock
  let charUpdate: Mock<(id: string, patch: unknown) => Promise<void>>
  let bankUpdate: Mock<(id: string, patch: unknown) => Promise<void>>
  /** settle 통지 기록 — `${outcome}:${id}:${JSON}` 형태. */
  let settled: string[]

  function makeEngine(capacity?: number): SaveEngine {
    const engine = new SaveEngine(
      { updateById: charUpdate } as unknown as CharacterRepository,
      { updateById: bankUpdate } as unknown as BankRepository,
      { upsert: vi.fn(() => Promise.resolve()) } as unknown as WorldRepository,
      {
        deleteIfExists: vi.fn(() => Promise.resolve()),
        upsert: vi.fn(() => Promise.resolve()),
      } as unknown as ObjectRepository,
      NOOP_LOGGER,
      {
        clock,
        queueOptions: { sleep: immediate, ...(capacity === undefined ? {} : { capacity }) },
      },
    )
    engine.start()
    return engine
  }

  /** 엔진 내부 큐(floor 관측용). */
  function queueOf(engine: SaveEngine): AsyncWriteQueue {
    return (engine as unknown as { queue: AsyncWriteQueue }).queue
  }

  function floorsOf(engine: SaveEngine): Map<string, number> {
    return (queueOf(engine) as unknown as { floors: Map<string, number> }).floors
  }

  /** characters 어댑터가 받은 (id, patch) 목록. */
  function charWrites(id: string): unknown[] {
    return charUpdate.mock.calls.filter(([callId]) => callId === id).map(([, patch]) => patch)
  }

  beforeEach(() => {
    clock = new FakeClock()
    charUpdate = vi.fn<(id: string, patch: unknown) => Promise<void>>(() => Promise.resolve())
    bankUpdate = vi.fn<(id: string, patch: unknown) => Promise<void>>(() => Promise.resolve())
    settled = []
    const engineProto = SaveEngine.prototype as unknown as {
      settle(entry: DirtyEntry, outcome: WriteOutcome): void
    }
    const originalSettle = engineProto.settle
    vi.spyOn(engineProto, 'settle').mockImplementation(function (
      this: SaveEngine,
      entry: DirtyEntry,
      outcome: WriteOutcome,
    ) {
      settled.push(`${outcome}:${entry.id}:${JSON.stringify(entry.snapshot)}`)
      originalSettle.call(this, entry, outcome)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('마킹 보류: fence 중 마킹은 flush에서 write되지 않고(다른 키는 정상) release 뒤 최신 스냅샷 1건만 write된다', async () => {
    const engine = makeEngine()
    const handle = await engine.openFence([C1])

    engine.markDirty('characters', 'c1', { gold: 1 })
    engine.markDirty('characters', 'c2', { gold: 50 })
    clock.tick()
    await barrier()

    expect(charWrites('c1')).toEqual([])
    expect(charWrites('c2')).toEqual([{ gold: 50 }])

    // fence 중 재마킹은 평소대로 코얼레싱되고 peekPending은 보류 스냅샷을 돌려준다.
    engine.markDirty('characters', 'c1', { gold: 2 })
    expect(engine.peekPending('characters', 'c1')).toEqual({ gold: 2 })
    clock.tick()
    await barrier()
    expect(charWrites('c1')).toEqual([])

    handle.release()
    clock.tick()
    await barrier()
    expect(charWrites('c1')).toEqual([{ gold: 2 }])
  })

  it('open 시 큐 pending은 동기로 취소된다', async () => {
    // pending 취소: b1이 in-flight로 막힌 동안 c1 옛 스냅샷이 pending에 있다.
    const bankGate = gate()
    bankUpdate.mockImplementation(() => bankGate.promise)
    const engine = makeEngine()
    engine.markDirty('bankAccounts', 'b1', { gold: 0 })
    clock.tick()
    await barrier() // b1 in-flight
    engine.markDirty('characters', 'c1', { gold: 1 })
    clock.tick()
    await barrier() // 워커가 b1에 묶여 c1은 pending에 머문다
    expect(queueOf(engine).hasActivity('characters', 'c1')).toBe(true)

    const opened = engine.openFence([C1])
    // 반환 직후(await 전) pending이 이미 비어 있다.
    expect(queueOf(engine).hasActivity('characters', 'c1')).toBe(false)
    const handle = await opened
    expect(engine.peekPending('characters', 'c1')).toBeUndefined()
    bankGate.open()
    handle.release()
    await engine.shutdown()
    expect(charWrites('c1')).toEqual([])
  })

  it('in-flight 옛 엔트리: 지연 어댑터의 write가 끝난 뒤에만 openFence가 resolve한다', async () => {
    const order: string[] = []
    const charGate = gate()
    charUpdate.mockImplementationOnce(async (_id, patch) => {
      await charGate.promise
      order.push(`write:${JSON.stringify(patch)}`)
    })
    const engine = makeEngine()
    engine.markDirty('characters', 'c1', { gold: 1 })
    clock.tick()
    await barrier() // c1 in-flight

    const opened = engine.openFence([C1])
    const state = track(opened)
    void opened.then(() => order.push('opened'))
    await barrier()
    expect(state.done).toBe(false)

    charGate.open()
    const handle = await opened
    expect(order).toEqual(['write:{"gold":1}', 'opened'])
    expect(engine.peekPending('characters', 'c1')).toBeUndefined()
    handle.release()
  })

  it('네 번째 상태: capacity 1 큐에서 수락 대기 중인 옛 엔트리는 open·release 뒤 깨어나도 superseded이고 write 0건이다', async () => {
    const bankGate = gate()
    bankUpdate.mockImplementation((id) => (id === 'b0' ? bankGate.promise : Promise.resolve()))
    const engine = makeEngine(1)
    engine.markDirty('bankAccounts', 'b0', { gold: 0 })
    clock.tick()
    await barrier() // b0 in-flight
    engine.markDirty('bankAccounts', 'f', { gold: 1 })
    clock.tick()
    await barrier() // pending {f} = capacity
    engine.markDirty('characters', 'c1', { gold: 100 })
    clock.tick()
    await barrier() // c1 옛 엔트리 수락 대기
    expect(queueOf(engine).awaitingAcceptanceCount).toBe(1)

    const handle = await engine.openFence([C1])
    handle.release()
    bankGate.open()
    await engine.shutdown()

    expect(settled).toContain('superseded:c1:{"gold":100}')
    expect(charWrites('c1')).toEqual([])
    expect(engine.peekPending('characters', 'c1')).toBeUndefined()
  })

  it('보류 스냅샷 영속(B1 회귀): floor 없음·있음 모두 재마킹 없이 release 뒤 S가 write되고, 옛 수락 대기 엔트리는 superseded다', async () => {
    // (1) floor 없음 — 그 키가 한 번도 checkout되지 않았다.
    {
      const engine = makeEngine()
      engine.markDirty('characters', 'c1', { gold: 7 })
      const handle = await engine.openFence([C1])
      expect(floorsOf(engine).size).toBe(0)
      handle.release()
      clock.tick()
      await barrier()
      expect(charWrites('c1')).toEqual([{ gold: 7 }])
    }
    charUpdate.mockClear()

    // (2) floor 있음 — 옛 엔트리 S0이 in-flight인 동안 S가 registry에 있다.
    {
      const charGate = gate()
      charUpdate.mockImplementationOnce(() => charGate.promise)
      const engine = makeEngine()
      engine.markDirty('characters', 'c1', { gold: 1 })
      clock.tick()
      await barrier() // S0 in-flight
      engine.markDirty('characters', 'c1', { gold: 8 }) // S
      const opened = engine.openFence([C1])
      expect(floorsOf(engine).has('characters:c1')).toBe(true)
      charGate.open()
      const handle = await opened
      handle.release()
      clock.tick()
      await barrier()
      expect(charWrites('c1')).toEqual([{ gold: 1 }, { gold: 8 }])
    }
    charUpdate.mockClear()
    settled = []

    // (3) 네 번째 상태의 옛 엔트리 동반 — 옛 것만 superseded, S는 write된다.
    {
      const bankGate = gate()
      bankUpdate.mockImplementation((id) => (id === 'b0' ? bankGate.promise : Promise.resolve()))
      const engine = makeEngine(1)
      engine.markDirty('bankAccounts', 'b0', { gold: 0 })
      clock.tick()
      await barrier()
      engine.markDirty('bankAccounts', 'f', { gold: 1 })
      clock.tick()
      await barrier()
      engine.markDirty('characters', 'c1', { gold: 100 }) // 옛 엔트리
      clock.tick()
      await barrier() // 수락 대기
      engine.markDirty('characters', 'c1', { gold: 9 }) // S(registry)
      const handle = await engine.openFence([C1])
      handle.release()
      const done = engine.shutdown()
      bankGate.open()
      await done
      expect(settled).toContain('superseded:c1:{"gold":100}')
      expect(charWrites('c1')).toEqual([{ gold: 9 }])
    }
  })

  it('floor 수명: 활동 0이면 floor를 만들지 않고, 활동 > 0이면 활동이 0이 될 때 지워지며 이후 새 마킹이 정상 write된다', async () => {
    // 활동 0 — 앞선 write가 끝나 큐에 c1 활동이 없다(checkedOutSeq는 있다).
    const engine = makeEngine()
    engine.markDirty('characters', 'c1', { gold: 1 })
    clock.tick()
    await barrier()
    expect(queueOf(engine).hasActivity('characters', 'c1')).toBe(false)
    const first = await engine.openFence([C1])
    expect(floorsOf(engine).size).toBe(0)
    first.release()
    engine.markDirty('characters', 'c1', { gold: 2 })
    clock.tick()
    await barrier()
    expect(charWrites('c1')).toEqual([{ gold: 1 }, { gold: 2 }])

    // 활동 > 0 — in-flight 동안 open하면 floor가 생기고, write 종결로 활동이 0이 되면 지워진다.
    const charGate = gate()
    charUpdate.mockImplementationOnce(() => charGate.promise)
    engine.markDirty('characters', 'c1', { gold: 3 })
    clock.tick()
    await barrier()
    const opened = engine.openFence([C1])
    expect(floorsOf(engine).get('characters:c1')).toBeDefined()
    charGate.open()
    const second = await opened
    expect(floorsOf(engine).has('characters:c1')).toBe(false)
    second.release()
    engine.markDirty('characters', 'c1', { gold: 4 })
    clock.tick()
    await barrier()
    expect(charWrites('c1')).toEqual([{ gold: 1 }, { gold: 2 }, { gold: 3 }, { gold: 4 }])
  })

  it('동기 실패 형태: shutdown 뒤·이미 열린 키·빈 id·중복 키는 동기 throw이고, 실패한 호출은 어떤 키도 등록하지 않는다', async () => {
    const engine = makeEngine()
    const b1Handle = await engine.openFence([B1])

    expect(() => engine.openFence([B1])).toThrow(FenceAlreadyOpenError)
    expect(() => engine.openFence([{ collection: 'characters', id: '' }])).toThrow(Error)
    expect(() => engine.openFence([C1, { ...C1 }])).toThrow(/중복/)

    // [A, B]에서 B만 열려 있으면 throw 뒤 A는 fence 집합에 없다.
    expect(() => engine.openFence([C1, B1])).toThrow(FenceAlreadyOpenError)
    // [A, 빈 id]도 A를 등록하지 않는다.
    expect(() => engine.openFence([C2, { collection: 'characters', id: '' }])).toThrow(Error)
    const c1Free = track(engine.whenUnfenced('characters', 'c1'))
    const c2Free = track(engine.whenUnfenced('characters', 'c2'))
    await Promise.resolve()
    await Promise.resolve()
    expect(c1Free.done).toBe(true)
    expect(c2Free.done).toBe(true)
    engine.markDirty('characters', 'c1', { gold: 1 })
    engine.markDirty('characters', 'c2', { gold: 2 })
    engine.markDirty('bankAccounts', 'b1', { gold: 3 })
    clock.tick()
    await barrier()
    expect(charWrites('c1')).toEqual([{ gold: 1 }])
    expect(charWrites('c2')).toEqual([{ gold: 2 }])
    expect(bankUpdate).not.toHaveBeenCalled()

    // shutdown 시작 뒤(완료 전 포함) openFence는 동기 throw한다.
    b1Handle.release()
    const done = engine.shutdown()
    expect(() => engine.openFence([C1])).toThrow(SaveEngineShuttingDownError)
    await done
    expect(() => engine.openFence([C1])).toThrow(SaveEngineShuttingDownError)
  })

  it('이중 open throw·release 멱등·whenUnfenced 즉시/해제 후 resolve·saveNow와 shutdown이 해제를 기다린다', async () => {
    const engine = makeEngine()

    // whenUnfenced — fence가 없으면 즉시 resolve.
    const free = track(engine.whenUnfenced('characters', 'c1'))
    await Promise.resolve()
    await Promise.resolve()
    expect(free.done).toBe(true)

    const handle = await engine.openFence([C1])
    expect(() => engine.openFence([C1])).toThrow(FenceAlreadyOpenError)
    const waiting = track(engine.whenUnfenced('characters', 'c1'))

    // saveNow는 해제를 기다린다.
    const saved = engine.saveNow('characters', 'c1', { gold: 5 }, 'test')
    const savedState = track(saved)
    await barrier()
    expect(waiting.done).toBe(false)
    expect(savedState.done).toBe(false)
    expect(charUpdate).not.toHaveBeenCalled()

    handle.release()
    handle.release() // 멱등 — throw 없음
    await saved
    expect(waiting.done).toBe(true)
    expect(charWrites('c1')).toEqual([{ gold: 5 }])

    // 해제된 옛 핸들의 release는 같은 키의 새 fence를 풀지 않는다.
    const next = await engine.openFence([C1])
    handle.release()
    const stillFenced = track(engine.whenUnfenced('characters', 'c1'))
    await barrier()
    expect(stillFenced.done).toBe(false)

    // shutdown은 열린 fence의 해제를 기다린 뒤 flush한다(다른 키도 그 뒤에 write).
    engine.markDirty('characters', 'c1', { gold: 6 })
    engine.markDirty('characters', 'c2', { gold: 60 })
    const done = engine.shutdown()
    const doneState = track(done)
    await barrier()
    expect(doneState.done).toBe(false)
    expect(charWrites('c2')).toEqual([])

    next.release()
    await done
    expect(charWrites('c1')).toEqual([{ gold: 5 }, { gold: 6 }])
    expect(charWrites('c2')).toEqual([{ gold: 60 }])
  })
})
