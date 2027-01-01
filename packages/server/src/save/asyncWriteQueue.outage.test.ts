import { inspect } from 'node:util'
import {
  MongoNetworkError,
  MongoNotConnectedError,
  MongoServerError,
  MongoServerSelectionError,
  type TopologyDescription,
} from 'mongodb'
import { describe, it, expect, vi } from 'vitest'
import { ZodError } from 'zod'
import { DocumentNotFoundError } from '../repo/types.js'
import { AsyncWriteQueue, MAX_RETRIES, type WriteOutcome } from './asyncWriteQueue.js'
import type { DirtyEntry } from './dirtyTracker.js'
import type { SaveLogger } from './logger.js'
import { ManualTimers } from './manualTimers.testutil.js'

/** 기다림이 없는 코드에서 끝나지 않을 수 있는 시험의 시간 상한(ms). */
const TEST_LIMIT_MS = 5_000

/** 쉬는 간격의 상한(ms) — 이만큼 옮기면 어느 쉬기든 끝난다. */
const LONGEST_PAUSE_MS = 10_000

/** 포기 시한(ms) — 첫 쉬기(1초)보다 짧아 쉬는 중에 지난다. */
const DEADLINE_MS = 500

/** 포기한 엔트리마다 남는 로그의 메시지 — 기다림의 로그와 가려 센다. */
const GIVE_UP_MESSAGE = '종료 시한이 지나도록 DB에 닿지 못해 저장을 버린다'

const COLLECTION = 'characters'

/** 스냅샷에만 들어 있는 글자 — 로그에 게임 내용이 새는지 본다. */
const SNAPSHOT_MARK = '스냅샷에만-있는-글자'

/** 남은 마이크로태스크를 모두 돌린다(워커 진행 관찰용). */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const unreachable = (): Error => new MongoNetworkError('연결 끊김')
const times = <T>(count: number, make: () => T): T[] => Array.from({ length: count }, make)

/** 기록하는 logger. throws면 기록한 뒤 던진다. */
function recordingLogger(throws = false) {
  const write = (): void => {
    if (throws) throw new Error('logger 고장')
  }
  return {
    error: vi.fn<SaveLogger['error']>(write),
    info: vi.fn<SaveLogger['info']>(write),
  }
}

/** 마킹 순번은 1부터다 — 0은 늘 가장 낡은 엔트리다. */
function makeHarness(
  options: { capacity?: number; loggerThrows?: boolean; settledThrows?: boolean } = {},
) {
  const timers = new ManualTimers()
  const logger = recordingLogger(options.loggerThrows)
  const attempts: string[] = []
  const saved: string[] = []
  const settled: string[] = []
  const failures = new Map<string, Error[]>()
  let gate: Promise<void> | null = null
  let lastSeq = 0

  const adapter = async (id: string, snapshot: unknown): Promise<void> => {
    const label = `${id}${(snapshot as { v: number }).v}`
    attempts.push(label)
    if (gate !== null) await gate
    const error = failures.get(id)?.shift()
    if (error !== undefined) throw error
    saved.push(label)
  }

  const queue = new AsyncWriteQueue({ [COLLECTION]: adapter }, logger, {
    capacity: options.capacity,
    sleep: () => Promise.resolve(),
    now: timers.now,
    startTimer: timers.startTimer,
    onSettled: (entry: DirtyEntry, outcome: WriteOutcome) => {
      settled.push(`${entry.id}${(entry.snapshot as { v: number }).v}:${outcome}`)
      if (options.settledThrows === true) throw new Error('통지 처리기 고장')
    },
  })

  const job = (id: string, v: number, seq: number): DirtyEntry => ({
    collection: COLLECTION,
    id,
    snapshot: { v, mark: SNAPSHOT_MARK },
    seq,
  })

  return {
    queue,
    timers,
    logger,
    /** 어댑터가 불린 순서(`<id><v>`). */
    attempts,
    /** 쓰기가 성공한 순서. */
    saved,
    /** 종결 통지(`<id><v>:<결과>`). */
    settled,
    /** 그 id의 다음 시도들을 차례로 실패시킨다. 다 쓰면 성공한다. */
    fail: (id: string, errors: Error[]): void => {
      failures.set(id, [...errors])
    },
    /** 새 순번을 붙여 넣는다. */
    put: (id: string, v = 1): { seq: number; accepted: Promise<void> } => {
      lastSeq += 1
      return { seq: lastSeq, accepted: queue.enqueue(job(id, v, lastSeq)) }
    },
    /** 순번을 정해 넣는다(낡은 엔트리 만들기). */
    putWithSeq: (id: string, v: number, seq: number): Promise<void> => queue.enqueue(job(id, v, seq)),
    /** 시도를 붙들어 둔다. 돌려준 함수를 부르면 이어진다. */
    hold: (): (() => void) => {
      let release!: () => void
      gate = new Promise((resolve) => {
        release = resolve
      })
      return () => {
        gate = null
        release()
      }
    },
    /** 포기 로그의 내용. */
    giveUpLogs: (): Record<string, unknown>[] =>
      logger.error.mock.calls
        .filter(([, message]) => message === GIVE_UP_MESSAGE)
        .map(([context]) => context),
    /** 쉬기 하나를 끝내고 다음 시도까지 돌린다. */
    rest: async (ms = LONGEST_PAUSE_MS): Promise<void> => {
      timers.advance(ms)
      await flush()
    },
  }
}

type Harness = ReturnType<typeof makeHarness>

/** a의 쓰기가 여러 번 닿지 못하다 복구된다. */
async function recoverAfterFailures(h: Harness): Promise<void> {
  h.fail('a', times(MAX_RETRIES + 2, unreachable))
  void h.put('a')
  await flush()
  for (let i = 0; i < MAX_RETRIES + 2; i += 1) await h.rest()
}

/** a1의 시도 중에 a2가 들어오고, a1이 닿지 못한 뒤 복구된다. 뒤에는 b가 있다. */
async function replaceDuringAttempt(h: Harness): Promise<void> {
  h.fail('a', [unreachable()])
  const release = h.hold()
  void h.put('a', 1)
  void h.put('b', 1)
  await flush()
  void h.put('a', 2)
  release()
  await flush()
  await h.rest()
}

/** a의 시도 중에 evict가 불리고 그 시도가 닿지 못한다. */
async function evictDuringAttempt(h: Harness): Promise<{ evicted: boolean }> {
  h.fail('a', [unreachable()])
  const release = h.hold()
  void h.put('a')
  await flush()
  const state = { evicted: false }
  void h.queue.evict(COLLECTION, 'a').then(() => {
    state.evicted = true
  })
  await flush()
  expect(state.evicted).toBe(false)
  release()
  await flush()
  return state
}

/** a의 시도 중에 floor가 걸리고(필요하면 evict까지) 그 시도가 닿지 못한다. */
async function floorDuringAttempt(h: Harness, alsoEvict: boolean): Promise<void> {
  h.fail('a', [unreachable()])
  const release = h.hold()
  const { seq } = h.put('a')
  await flush()
  h.queue.setFloor(COLLECTION, 'a', seq)
  if (alsoEvict) void h.queue.evict(COLLECTION, 'a')
  release()
  await flush()
}

describe('AsyncWriteQueue — DB에 닿지 못하는 동안', { timeout: TEST_LIMIT_MS }, () => {
  it('1. 재시도 횟수보다 많이 닿지 못해도 버리지 않고 복구되면 저장한다', async () => {
    const h = makeHarness()
    await recoverAfterFailures(h)

    expect(h.attempts).toHaveLength(MAX_RETRIES + 3)
    expect(h.saved).toEqual(['a1'])
    expect(h.settled).toEqual(['a1:acked'])
  })

  it.each<[string, () => Error]>([
    // 생성자가 둘째 인자의 error를 읽으므로 빈 객체라도 넘겨야 한다.
    [
      '서버 선택 실패',
      () => new MongoServerSelectionError('선택 실패', {} as unknown as TopologyDescription),
    ],
    ['네트워크 오류', unreachable],
    [
      'RetryableWriteError 라벨',
      () =>
        new MongoServerError({ message: '종료 중', code: 91, errorLabels: ['RetryableWriteError'] }),
    ],
  ])('2. 닿지 못한 오류는 기다림으로 간다 — %s', async (_name, makeError) => {
    const h = makeHarness()
    h.fail('a', [makeError()])
    void h.put('a')
    await flush()

    expect(h.attempts).toEqual(['a1'])
    expect(h.timers.activeDelays).toEqual([1_000])

    await h.rest()
    expect(h.settled).toEqual(['a1:acked'])
  })

  it('3. 쉬는 간격이 1, 2, 4, 8, 10, 10초이고 성공한 뒤의 다음 단절은 1초부터다', async () => {
    const h = makeHarness()
    const delays = [1_000, 2_000, 4_000, 8_000, 10_000, 10_000]
    h.fail('a', times(delays.length, unreachable))
    void h.put('a')
    await flush()

    for (const [index, delay] of delays.entries()) {
      expect(h.timers.activeDelays).toEqual([delay])
      await h.rest(delay - 1)
      expect(h.attempts).toHaveLength(index + 1)
      await h.rest(1)
      expect(h.attempts).toHaveLength(index + 2)
    }
    expect(h.saved).toEqual(['a1'])

    h.fail('b', [unreachable()])
    void h.put('b')
    await flush()
    expect(h.timers.activeDelays).toEqual([1_000])
  })

  describe('4. 기다리던 중에 다른 오류가 난다', () => {
    /** a가 두 번 닿지 못한 뒤 주어진 오류로 버려지고, 이어서 b가 닿지 못한다. */
    async function failThenAnswer(makeError: () => Error): Promise<Harness> {
      const h = makeHarness()
      h.fail('a', [unreachable(), unreachable(), ...times(MAX_RETRIES + 1, makeError)])
      h.fail('b', [unreachable()])
      void h.put('a')
      void h.put('b')
      await flush()
      await h.rest(1_000)
      await h.rest(2_000)
      return h
    }

    it.each<[string, () => Error, number]>([
      ['DocumentNotFoundError', () => new DocumentNotFoundError(COLLECTION, 'a'), 1],
      [
        '라벨 없는 MongoServerError',
        () => new MongoServerError({ message: '중복 키', code: 11000 }),
        MAX_RETRIES + 1,
      ],
    ])('DB가 답한 %s는 기다림을 끝낸다', async (_name, makeError, tries) => {
      const h = await failThenAnswer(makeError)

      expect(h.attempts.filter((label) => label === 'a1')).toHaveLength(2 + tries)
      expect(h.settled).toEqual(['a1:discarded'])
      expect(h.logger.info).toHaveBeenCalledTimes(1)
      expect(h.logger.info).toHaveBeenCalledWith({ stalledMs: 3_000 }, expect.any(String))
      expect(h.timers.activeDelays).toEqual([1_000])
    })

    it.each<[string, () => Error, number]>([
      ['ZodError', () => new ZodError([]), 1],
      ['MongoNotConnectedError', () => new MongoNotConnectedError('닫힌 클라이언트'), MAX_RETRIES + 1],
      ['일반 Error', () => new Error('boom'), MAX_RETRIES + 1],
    ])('DB의 답이 아닌 %s는 기다림을 바꾸지 않는다', async (_name, makeError, tries) => {
      const h = await failThenAnswer(makeError)

      expect(h.attempts.filter((label) => label === 'a1')).toHaveLength(2 + tries)
      expect(h.settled).toEqual(['a1:discarded'])
      expect(h.logger.info).not.toHaveBeenCalled()
      expect(h.timers.activeDelays).toEqual([4_000])
    })
  })

  it('5. 시도 중 들어온 같은 키의 새 엔트리가 맨 앞 자리를 이어받고 옛 것은 통지가 없다', async () => {
    const h = makeHarness()
    await replaceDuringAttempt(h)

    expect(h.attempts).toEqual(['a1', 'a2', 'b1'])
    expect(h.saved).toEqual(['a2', 'b1'])
    expect(h.settled).toEqual(['a2:acked', 'b1:acked'])
  })

  it('6. 맨 앞이 여러 번 실패해도 넣은 순서대로 저장하고 그동안 뒤 키를 시도하지 않는다', async () => {
    const h = makeHarness()
    const failureCount = MAX_RETRIES + 2
    h.fail('a', times(failureCount, unreachable))
    for (const id of ['a', 'b', 'c']) void h.put(id)
    await flush()
    for (let i = 1; i < failureCount; i += 1) await h.rest()

    expect(h.attempts).toEqual(times(failureCount, () => 'a1'))
    await h.rest()
    expect(h.saved).toEqual(['a1', 'b1', 'c1'])
  })

  describe('7. capacity 1에서 대기자가 여럿이다', () => {
    it('맨 앞이 여러 번 실패해도 넣은 순서대로 저장하고 pending은 capacity + 1을 넘지 않는다', async () => {
      const h = makeHarness({ capacity: 1 })
      // 대기자 셋이 한 바퀴 돌아 제자리로 오지 않게 3의 배수가 아닌 횟수만큼 다시 꺼낸다.
      const failureCount = 4
      h.fail('a', times(failureCount, unreachable))
      const ids = ['a', 'b', 'c', 'd', 'e']
      const accepted = ids.map((id) => h.put(id).accepted)
      await flush()
      for (let i = 0; i < failureCount; i += 1) {
        expect(h.queue.pendingSize).toBe(2)
        expect(h.queue.waiterCount).toBe(3)
        await h.rest()
      }
      await Promise.all(accepted)
      await h.queue.drain()

      expect(h.saved).toEqual(['a1', 'b1', 'c1', 'd1', 'e1'])
    })

    it('쉬는 중 evict가 빈자리를 만들지 못하면 대기자의 순서가 바뀌지 않는다', async () => {
      const h = makeHarness({ capacity: 1 })
      h.fail('a', [unreachable()])
      const accepted = ['a', 'b', 'c', 'd', 'e'].map((id) => h.put(id).accepted)
      await flush()

      await h.queue.evict(COLLECTION, 'b')
      await flush()
      await h.rest()
      await Promise.all(accepted)
      await h.queue.drain()

      expect(h.saved).toEqual(['a1', 'c1', 'd1', 'e1'])
    })
  })

  it('8. 쉬는 중 맨 앞 키의 evict는 시계를 옮기지 않아도 끝나고 그 엔트리는 쓰이지 않는다', async () => {
    const h = makeHarness()
    h.fail('a', [unreachable()])
    void h.put('a')
    void h.put('b')
    await flush()
    expect(h.timers.activeDelays).toEqual([1_000])

    await h.queue.evict(COLLECTION, 'a')
    expect(h.timers.now()).toBe(0)
    expect(h.queue.hasActivity(COLLECTION, 'a')).toBe(false)

    await h.rest()
    expect(h.attempts).toEqual(['a1', 'b1'])
    expect(h.settled).toEqual(['b1:acked'])
  })

  it('9. 시도 중 evict는 그 시도가 실패하면 곧바로 끝나고 엔트리는 discarded로 끝난다', async () => {
    const h = makeHarness()
    const state = await evictDuringAttempt(h)

    expect(state.evicted).toBe(true)
    expect(h.timers.now()).toBe(0)
    await h.rest()
    expect(h.attempts).toEqual(['a1'])
    expect(h.settled).toEqual(['a1:discarded'])
  })

  it.each<[string, Error[], string]>([
    ['닿지 못하면 discarded', [new Error('일시 실패'), unreachable()], 'a1:discarded'],
    ['성공하면 acked', [new Error('일시 실패')], 'a1:acked'],
  ])('9. 시도 중 evict 뒤 일시 실패의 재시도가 %s다', async (_name, errors, expected) => {
    const h = makeHarness()
    h.fail('a', errors)
    const release = h.hold()
    void h.put('a')
    await flush()
    const evicted = h.queue.evict(COLLECTION, 'a')
    release()
    await evicted
    await h.rest()

    expect(h.attempts).toEqual(['a1', 'a1'])
    expect(h.settled).toEqual([expected])
  })

  it.each([
    ['floor만 걸린다', false],
    ['evict까지 불린다', true],
  ])('10. 시도 중 floor 이하가 된 엔트리는 superseded로 끝난다 — %s', async (_name, alsoEvict) => {
    const h = makeHarness()
    await floorDuringAttempt(h, alsoEvict)
    await h.rest()

    expect(h.attempts).toEqual(['a1'])
    expect(h.settled).toEqual(['a1:superseded'])
  })

  it('11. 시도 중 evict 뒤 들어온 새 엔트리는 제자리에서 저장되고 옛 것은 discarded다', async () => {
    const h = makeHarness()
    h.fail('a', [unreachable()])
    const release = h.hold()
    void h.put('a', 1)
    void h.put('b', 1)
    await flush()
    void h.queue.evict(COLLECTION, 'a')
    void h.put('a', 2)
    release()
    await flush()
    await h.rest()

    expect(h.attempts).toEqual(['a1', 'b1', 'a2'])
    expect(h.settled).toEqual(['a1:discarded', 'b1:acked', 'a2:acked'])
  })

  describe('12. 키의 활동이 정확히 닫힌다', () => {
    it.each<[string, (h: Harness) => Promise<unknown>]>([
      ['1. 복구', recoverAfterFailures],
      ['5. 새 엔트리로 바뀜', replaceDuringAttempt],
      ['9. 시도 중 evict', evictDuringAttempt],
      ['10. 시도 중 floor', (h) => floorDuringAttempt(h, false)],
      ['10. 시도 중 floor와 evict', (h) => floorDuringAttempt(h, true)],
    ])('%s 뒤 활동이 없고 더 낮은 seq도 저장된다', async (_name, scenario) => {
      const h = makeHarness()
      await scenario(h)
      await h.rest()
      expect(h.queue.hasActivity(COLLECTION, 'a')).toBe(false)

      await h.putWithSeq('a', 9, 0)
      await h.queue.drain()
      expect(h.saved.at(-1)).toBe('a9')
      expect(h.settled.at(-1)).toBe('a9:acked')
    })

    it('돌려놓은 동안에는 활동이 남아 낡은 엔트리를 막는다', async () => {
      const h = makeHarness()
      h.fail('a', [unreachable(), unreachable()])
      const release = h.hold()
      void h.put('a', 1)
      await flush()
      release()
      await flush()
      expect(h.queue.hasActivity(COLLECTION, 'a')).toBe(true)
      await h.putWithSeq('a', 8, 0)
      expect(h.settled).toEqual(['a8:superseded'])

      // 시도 중에 새 엔트리로 바뀐 뒤에도 같다.
      const releaseNext = h.hold()
      await h.rest()
      void h.put('a', 2)
      releaseNext()
      await flush()
      expect(h.queue.hasActivity(COLLECTION, 'a')).toBe(true)
      await h.putWithSeq('a', 9, 0)
      expect(h.settled).toEqual(['a8:superseded', 'a9:superseded'])

      await h.rest()
      expect(h.saved).toEqual(['a2'])
    })
  })

  it('13. 멈춘 때, 60초마다, 다시 시작된 때를 로그로 남기고 스냅샷은 남기지 않는다', async () => {
    const h = makeHarness()
    const error = unreachable()
    // 실패 시각(초): 0, 1, 3, 7, 15, 25, 35, 45, 55, 65, 75. 65초의 실패가 60초를 처음 넘긴다.
    const pauses = [1_000, 2_000, 4_000, 8_000, ...Array<number>(6).fill(10_000)]
    h.fail('a', times(pauses.length + 1, () => error))
    void h.put('a')
    void h.put('b')
    await flush()
    const context = { err: error, collection: COLLECTION, id: 'a', pending: 2 }
    expect(h.logger.error.mock.calls).toEqual([[context, expect.any(String)]])

    for (const pause of pauses.slice(0, 8)) await h.rest(pause)
    expect(h.timers.now()).toBe(55_000)
    expect(h.logger.error).toHaveBeenCalledTimes(1)

    await h.rest()
    expect(h.logger.error).toHaveBeenCalledTimes(2)
    expect(h.logger.error).toHaveBeenLastCalledWith(
      { ...context, stalledMs: 65_000 },
      expect.any(String),
    )
    await h.rest()
    expect(h.logger.error).toHaveBeenCalledTimes(2)
    expect(h.logger.info).not.toHaveBeenCalled()

    await h.rest()
    expect(h.saved).toEqual(['a1', 'b1'])
    expect(h.logger.error).toHaveBeenCalledTimes(2)
    expect(h.logger.info.mock.calls).toEqual([[{ stalledMs: 85_000 }, expect.any(String)]])

    const logged = inspect([h.logger.error.mock.calls, h.logger.info.mock.calls], { depth: null })
    expect(logged).not.toContain(SNAPSHOT_MARK)
  })

  it('14. logger가 던져도 엔트리를 잃지 않고 acked로 통지하며 뒤 엔트리도 저장한다', async () => {
    const h = makeHarness({ loggerThrows: true })
    await recoverAfterFailures(h)
    void h.put('b')
    await flush()

    expect(h.logger.error).toHaveBeenCalled()
    expect(h.logger.info).toHaveBeenCalled()
    expect(h.saved).toEqual(['a1', 'b1'])
    expect(h.settled).toEqual(['a1:acked', 'b1:acked'])
  })

  it('15. 쉬는 동안 들어온 엔트리가 두 번째 워커를 만들지 않는다', async () => {
    const h = makeHarness()
    h.fail('a', [unreachable()])
    void h.put('a')
    await flush()
    void h.put('b')
    void h.put('a', 2)
    await flush()

    expect(h.attempts).toEqual(['a1'])
    await h.rest()
    expect(h.attempts).toEqual(['a1', 'a2', 'b1'])
  })

  it('일시 실패의 횟수는 엔트리를 다시 꺼낼 때 처음부터 센다', async () => {
    const h = makeHarness()
    const transient = (): Error => new Error('일시 실패')
    h.fail('a', [
      ...times(MAX_RETRIES, transient),
      unreachable(),
      ...times(MAX_RETRIES, transient),
    ])
    void h.put('a')
    await flush()
    await h.rest()

    expect(h.settled).toEqual(['a1:acked'])
  })
})

describe('AsyncWriteQueue — 포기 시한', { timeout: TEST_LIMIT_MS }, () => {
  const IDS = ['a', 'b', 'c', 'd', 'e']
  const logOf = (id: string): Record<string, unknown> => ({ collection: COLLECTION, id })

  /** a는 늘 닿지 못한다. ids를 넣고, 쉬는 중이거나 대기자가 있는 채로 시한을 넘긴다. */
  async function giveUpWhilePausing(
    h: Harness,
    ids: string[],
  ): Promise<{ accepted: Promise<void[]> }> {
    h.fail('a', times(20, unreachable))
    const accepted = Promise.all(ids.map((id) => h.put(id).accepted))
    await flush()
    h.queue.startGiveUpDeadline(DEADLINE_MS)
    expect(h.timers.activeDelays).toEqual([1_000, DEADLINE_MS])
    await h.rest(DEADLINE_MS)
    return { accepted }
  }

  /** ids를 넣고 a의 시도 중에 시한을 넘긴다. 돌려준 함수가 그 시도를 끝낸다. */
  async function passDuringAttempt(h: Harness, ids: string[]): Promise<() => Promise<void>> {
    const release = h.hold()
    for (const id of ids) void h.put(id)
    await flush()
    h.queue.startGiveUpDeadline(DEADLINE_MS)
    await h.rest(DEADLINE_MS)
    expect(h.attempts).toEqual(['a1'])
    expect(h.settled).toEqual([])
    return async () => {
      release()
      await flush()
    }
  }

  it('16. 쉬는 중 시한이 지나면 곧바로 깨어 더 시도하지 않고 모두 버린다', async () => {
    const h = makeHarness()
    await giveUpWhilePausing(h, ['a', 'b', 'c'])

    expect(h.timers.now()).toBe(DEADLINE_MS)
    expect(h.attempts).toEqual(['a1'])
    expect(h.settled).toEqual(['a1:discarded', 'b1:discarded', 'c1:discarded'])
    expect(h.timers.activeDelays).toEqual([])
  })

  it('17. 시도 중 시한이 지나고 그 시도가 닿지 못하면 더 시도하지 않고 모두 버린다', async () => {
    const h = makeHarness()
    h.fail('a', [unreachable()])
    const finish = await passDuringAttempt(h, ['a', 'b', 'c'])
    await finish()

    expect(h.attempts).toEqual(['a1'])
    expect(h.settled).toEqual(['a1:discarded', 'b1:discarded', 'c1:discarded'])
    expect(h.timers.activeDelays).toEqual([])
  })

  describe('18. capacity 1에서 대기자가 있을 때 포기한다', () => {
    it('enqueue와 drain이 모두 끝나고 아무것도 남지 않는다', async () => {
      const h = makeHarness({ capacity: 1 })
      const { accepted } = await giveUpWhilePausing(h, IDS)
      await accepted
      await h.queue.drain()

      expect(h.attempts).toEqual(['a1'])
      expect(h.settled).toEqual(IDS.map((id) => `${id}1:discarded`))
      expect(h.giveUpLogs()).toEqual(IDS.map(logOf))
      expect(h.queue.pendingSize).toBe(0)
      expect(h.queue.waiterCount).toBe(0)
      expect(h.queue.awaitingAcceptanceCount).toBe(0)
    })

    it('깨어난 대기자가 낡은 엔트리면 superseded이고 포기 로그가 없다', async () => {
      const h = makeHarness({ capacity: 1 })
      h.fail('a', [unreachable()])
      const puts = ['a', 'b', 'c', 'd'].map((id) => h.put(id))
      await flush()
      h.queue.setFloor(COLLECTION, 'c', puts[2]?.seq)
      h.queue.startGiveUpDeadline(DEADLINE_MS)
      await h.rest(DEADLINE_MS)
      await Promise.all(puts.map((put) => put.accepted))
      await h.queue.drain()

      expect(h.settled).toEqual(['a1:discarded', 'b1:discarded', 'c1:superseded', 'd1:discarded'])
      expect(h.giveUpLogs()).toEqual(['a', 'b', 'd'].map(logOf))
    })
  })

  it('19. 시한 전에 복구되면 모두 저장하고 버리지 않는다', async () => {
    const h = makeHarness()
    h.fail('a', times(2, unreachable))
    for (const id of ['a', 'b']) void h.put(id)
    await flush()
    h.queue.startGiveUpDeadline(30_000)
    await h.rest(1_000)
    await h.rest(2_000)
    await h.queue.drain()

    expect(h.settled).toEqual(['a1:acked', 'b1:acked'])
    expect(h.giveUpLogs()).toEqual([])
    expect(h.timers.activeDelays).toEqual([])
  })

  describe('20. DB에 닿는 동안은 시한이 지나도 버리지 않는다', () => {
    it('남은 것을 끝까지 저장하고 일시 실패의 재시도와 폐기도 그대로다', async () => {
      const h = makeHarness()
      const transient = (): Error => new Error('일시 실패')
      h.fail('b', times(MAX_RETRIES, transient))
      h.fail('c', times(MAX_RETRIES + 1, transient))
      const finish = await passDuringAttempt(h, ['a', 'b', 'c', 'd'])
      await finish()
      await h.queue.drain()

      expect(h.saved).toEqual(['a1', 'b1', 'd1'])
      expect(h.settled).toEqual(['a1:acked', 'b1:acked', 'c1:discarded', 'd1:acked'])
      expect(h.attempts.filter((label) => label === 'b1')).toHaveLength(MAX_RETRIES + 1)
      expect(h.attempts.filter((label) => label === 'c1')).toHaveLength(MAX_RETRIES + 1)
      expect(h.giveUpLogs()).toEqual([])
    })

    it('시한이 지난 뒤 저장되다가 다시 닿지 못하면 그때 곧바로 버린다', async () => {
      const h = makeHarness()
      h.fail('b', [unreachable()])
      const finish = await passDuringAttempt(h, ['a', 'b', 'c'])
      await finish()

      expect(h.attempts).toEqual(['a1', 'b1'])
      expect(h.settled).toEqual(['a1:acked', 'b1:discarded', 'c1:discarded'])
      expect(h.timers.activeDelays).toEqual([])
    })
  })

  it('21. 버린 엔트리마다 collection과 id만 담은 error 로그가 한 줄 남는다', async () => {
    const h = makeHarness()
    await giveUpWhilePausing(h, ['a', 'b', 'c'])

    expect(h.giveUpLogs()).toEqual(['a', 'b', 'c'].map(logOf))
    expect(inspect(h.logger.error.mock.calls, { depth: null })).not.toContain(SNAPSHOT_MARK)
  })

  it('21-1. 시한이 지난 뒤 일시 실패의 재시도가 닿지 못해도 곧바로 버린다', async () => {
    const h = makeHarness()
    h.fail('a', [new Error('일시 실패'), unreachable()])
    const finish = await passDuringAttempt(h, ['a', 'b'])
    await finish()

    expect(h.attempts).toEqual(['a1', 'a1'])
    expect(h.settled).toEqual(['a1:discarded', 'b1:discarded'])
    expect(h.timers.activeDelays).toEqual([])
  })

  it('21-2. 포기한 뒤 drain이 끝나기 전에 들어온 엔트리도 로그를 남기고 버린다', async () => {
    const h = makeHarness()
    await giveUpWhilePausing(h, ['a'])
    await h.put('b').accepted
    await h.queue.drain()

    expect(h.attempts).toEqual(['a1'])
    expect(h.settled).toEqual(['a1:discarded', 'b1:discarded'])
    expect(h.giveUpLogs()).toEqual(['a', 'b'].map(logOf))
    expect(h.queue.hasActivity(COLLECTION, 'b')).toBe(false)
  })

  it.each([
    ['evict되면 discarded', true, false, 'a1:discarded'],
    ['floor가 걸리면 superseded', false, true, 'a1:superseded'],
    ['둘 다면 superseded', true, true, 'a1:superseded'],
  ])('22. 시도 중 %s이고 포기 로그가 없다', async (_name, evicts, floors, expected) => {
    const h = makeHarness()
    h.fail('a', [unreachable()])
    const finish = await passDuringAttempt(h, ['a', 'b'])
    // 이 시험의 첫 엔트리 a의 순번은 1이다.
    if (floors) h.queue.setFloor(COLLECTION, 'a', 1)
    if (evicts) void h.queue.evict(COLLECTION, 'a')
    await finish()

    expect(h.settled).toEqual([expected, 'b1:discarded'])
    expect(h.giveUpLogs()).toEqual([logOf('b')])
    expect(h.queue.hasActivity(COLLECTION, 'a')).toBe(false)
  })

  it.each([
    ['logger가', { loggerThrows: true }],
    ['통지 처리기가', { settledThrows: true }],
    ['둘 다', { loggerThrows: true, settledThrows: true }],
  ])('23. %s 던져도 모두 discarded로 통지하고 drain이 끝난다', async (_name, options) => {
    const h = makeHarness({ capacity: 1, ...options })
    const { accepted } = await giveUpWhilePausing(h, IDS)
    await accepted
    await h.queue.drain()

    expect(h.settled).toEqual(IDS.map((id) => `${id}1:discarded`))
    for (const id of IDS) expect(h.queue.hasActivity(COLLECTION, id)).toBe(false)
  })

  it('24. drain이 끝나면 타이머와 활동이 없고 시한과 포기 상태가 처음으로 돌아간다', async () => {
    const h = makeHarness({ capacity: 1 })
    await giveUpWhilePausing(h, IDS)
    await h.queue.drain()
    expect(h.timers.activeDelays).toEqual([])
    for (const id of IDS) expect(h.queue.hasActivity(COLLECTION, id)).toBe(false)

    // 순번이 더 낮아도 저장된다 — 앞 엔트리의 seq 기록이 남지 않았다.
    h.fail('a', [])
    await h.putWithSeq('a', 9, 0)
    await flush()
    expect(h.saved).toEqual(['a9'])

    // 시한이 남아 있지 않으므로 다시 닿지 못하면 버리지 않고 기다린다.
    h.fail('a', [unreachable()])
    void h.put('a', 10)
    await flush()
    expect(h.timers.activeDelays).toEqual([1_000])
    await h.rest()
    expect(h.saved).toEqual(['a9', 'a10'])
  })

  it('25. 시한이 이미 걸려 있으면 다시 걸어도 처음 시한을 지킨다', async () => {
    const h = makeHarness()
    h.fail('a', times(20, unreachable))
    void h.put('a')
    await flush()
    h.queue.startGiveUpDeadline(DEADLINE_MS)
    h.queue.startGiveUpDeadline(30_000)

    expect(h.timers.activeDelays).toEqual([1_000, DEADLINE_MS])
    await h.rest(DEADLINE_MS)
    h.queue.startGiveUpDeadline(30_000)
    await h.queue.drain()
    expect(h.settled).toEqual(['a1:discarded'])
    expect(h.timers.activeDelays).toEqual([])
  })
})
