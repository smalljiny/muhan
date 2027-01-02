import { describe, it, expect, afterEach, vi, type Mock } from 'vitest'
import type { DirtyEntry } from './dirtyTracker.js'
import {
  AsyncWriteQueue,
  DEFAULT_CAPACITY,
  MAX_RETRIES,
  type OnWriteSettled,
  type WriteAdapter,
  type WriteOutcome,
} from './asyncWriteQueue.js'
import { NOOP_LOGGER } from './logger.js'
import { DocumentNotFoundError } from '../repo/types.js'
import { ZodError } from 'zod'

/** 마지막으로 발급한 테스트 마킹 순번 — DirtyTracker처럼 생성 순서대로 단조 증가한다. */
let lastSeq = 0

/**
 * 테스트용 DirtyEntry 팩토리. 호출마다 더 큰 seq를 붙인다 — 같은 키를 나중에 만든 엔트리가
 * 더 최신이라는 DirtyTracker의 마킹 순번 계약을 그대로 흉내 낸다.
 */
function job(collection: string, id: string, snapshot: unknown): DirtyEntry {
  lastSeq += 1
  return { collection, id, snapshot, seq: lastSeq }
}

/** backoff을 즉시 resolve해 비결정적 타이밍을 제거하는 주입 sleep. */
const immediate = (): Promise<void> => Promise.resolve()

/** 남은 microtask/macrotask를 flush한다(워커 진행 관찰용). */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('AsyncWriteQueue (unit)', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('상수', () => {
    it('DEFAULT_CAPACITY=1024, MAX_RETRIES=3을 노출한다', () => {
      expect(DEFAULT_CAPACITY).toBe(1024)
      expect(MAX_RETRIES).toBe(3)
    })

    it('capacity를 지정하지 않으면 DEFAULT_CAPACITY를 사용한다', () => {
      const queue = new AsyncWriteQueue({}, NOOP_LOGGER, { sleep: immediate })
      expect(queue.capacity).toBe(DEFAULT_CAPACITY)
    })
  })

  describe('enqueue + drain', () => {
    it('enqueue한 job 1건을 drain 시 collection 어댑터로 1회 dispatch한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })

      await queue.enqueue(job('characters', 'c1', { gold: 10 }))
      await queue.drain()

      expect(adapter).toHaveBeenCalledTimes(1)
      expect(adapter).toHaveBeenCalledWith('c1', { gold: 10 })
      expect(queue.pendingSize).toBe(0)
    })

    it('collection별로 서로 다른 어댑터에 dispatch한다', async () => {
      const charAdapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const roomAdapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const queue = new AsyncWriteQueue(
        { characters: charAdapter, roomStates: roomAdapter },
        NOOP_LOGGER,
        { sleep: immediate },
      )

      const enqueues = [
        queue.enqueue(job('characters', 'c1', { gold: 1 })),
        queue.enqueue(job('roomStates', '42', { open: true })),
      ]
      await queue.drain()
      await Promise.all(enqueues)

      expect(charAdapter).toHaveBeenCalledTimes(1)
      expect(charAdapter).toHaveBeenCalledWith('c1', { gold: 1 })
      expect(roomAdapter).toHaveBeenCalledTimes(1)
      expect(roomAdapter).toHaveBeenCalledWith('42', { open: true })
    })
  })

  describe('coalescing (last-value-wins)', () => {
    it('같은 collection:id를 burst enqueue하면 최종 1회만 write하고 마지막 값을 반영한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })

      // yield 없이 동기 burst로 enqueue해야 coalescing이 성립한다(호출 계약).
      const enqueues = [
        queue.enqueue(job('characters', 'x', { v: 1 })),
        queue.enqueue(job('characters', 'x', { v: 2 })),
        queue.enqueue(job('characters', 'x', { v: 3 })),
      ]
      await queue.drain()
      await Promise.all(enqueues)

      expect(adapter).toHaveBeenCalledTimes(1)
      expect(adapter).toHaveBeenCalledWith('x', { v: 3 })
    })

    it('서로 다른 키는 coalescing되지 않고 각각 write된다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })

      const enqueues = [
        queue.enqueue(job('characters', 'a', {})),
        queue.enqueue(job('characters', 'b', {})),
      ]
      await queue.drain()
      await Promise.all(enqueues)

      expect(adapter).toHaveBeenCalledTimes(2)
    })
  })

  describe('capacity-full backpressure', () => {
    it('pending이 capacity를 초과하면 enqueue가 공간이 생길 때까지 block한다', async () => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const adapter = vi.fn<WriteAdapter>(async () => {
        await gate
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { capacity: 2, sleep: immediate })

      const settled = { a: false, b: false, c: false, d: false }
      const eA = queue.enqueue(job('characters', 'a', {}))
      const eB = queue.enqueue(job('characters', 'b', {}))
      const eC = queue.enqueue(job('characters', 'c', {}))
      const eD = queue.enqueue(job('characters', 'd', {}))
      void eA.then(() => {
        settled.a = true
      })
      void eB.then(() => {
        settled.b = true
      })
      void eC.then(() => {
        settled.c = true
      })
      void eD.then(() => {
        settled.d = true
      })

      await flush()

      // 워커가 a를 in-flight로 가져가 슬롯 1개가 비어 c까지 수락되지만,
      // 게이트가 열리기 전까지 d는 capacity로 block된다.
      expect(settled.a).toBe(true)
      expect(settled.b).toBe(true)
      expect(settled.c).toBe(true)
      expect(settled.d).toBe(false)

      release()
      await queue.drain()
      await Promise.all([eA, eB, eC, eD])

      expect(adapter).toHaveBeenCalledTimes(4)
      expect(queue.pendingSize).toBe(0)
    })
  })

  describe('permanent 에러 (DocumentNotFoundError)', () => {
    it('재시도 없이 1회만 호출하고 logger로 기록한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() =>
        Promise.reject(new DocumentNotFoundError('characters', 'c1')),
      )
      const logger = { error: vi.fn(), info: vi.fn() }
      const queue = new AsyncWriteQueue({ characters: adapter }, logger, { sleep: immediate })

      await queue.enqueue(job('characters', 'c1', {}))
      await queue.drain()

      expect(adapter).toHaveBeenCalledTimes(1)
      expect(logger.error).toHaveBeenCalledTimes(1)
    })
  })

  describe('permanent 에러 (ZodError)', () => {
    it('스키마 검증 실패는 재시도 없이 1회만 호출하고 logger로 기록한다', async () => {
      const zodError = new ZodError([])
      const adapter = vi.fn<WriteAdapter>(() => Promise.reject(zodError))
      const logger = { error: vi.fn(), info: vi.fn() }
      const queue = new AsyncWriteQueue({ characters: adapter }, logger, { sleep: immediate })

      await queue.enqueue(job('characters', 'c1', { gold: 'malformed' }))
      await queue.drain()

      expect(adapter).toHaveBeenCalledTimes(1)
      expect(logger.error).toHaveBeenCalledTimes(1)
    })
  })

  describe('워커 body 방어 (logger·sleep이 throw해도 생존)', () => {
    it('주입된 logger.error가 throw해도 워커가 죽지 않고 후속 job을 처리한다', async () => {
      const seen: string[] = []
      const adapter = vi.fn<WriteAdapter>((id) => {
        seen.push(id)
        return id === 'bad'
          ? Promise.reject(new Error('일시적 네트워크 오류'))
          : Promise.resolve()
      })
      const logger = {
        error: vi.fn(() => {
          throw new Error('logger 자체가 터진다')
        }),
        info: vi.fn(),
      }
      const queue = new AsyncWriteQueue({ characters: adapter }, logger, { sleep: immediate })

      await queue.enqueue(job('characters', 'bad', {}))
      await queue.enqueue(job('characters', 'good', { v: 1 }))
      await expect(queue.drain()).resolves.toBeUndefined()

      expect(seen).toContain('good')
    })
  })

  describe('transient 에러 재시도', () => {
    it('MAX_RETRIES 안에서 성공하면 write가 완료된다(2회 실패 후 성공=3회 호출)', async () => {
      let n = 0
      const adapter = vi.fn<WriteAdapter>(() => {
        n += 1
        return n < 3 ? Promise.reject(new Error('일시적 네트워크 오류')) : Promise.resolve()
      })
      const sleep = vi.fn(() => Promise.resolve())
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep })

      await queue.enqueue(job('characters', 'c1', {}))
      await queue.drain()

      expect(adapter).toHaveBeenCalledTimes(3)
      expect(sleep).toHaveBeenCalledTimes(2)
    })

    it('계속 실패하면 1+MAX_RETRIES=4회 호출 후 최종 실패로 폐기하고 기록한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() =>
        Promise.reject(new Error('일시적 네트워크 오류')),
      )
      const logger = { error: vi.fn(), info: vi.fn() }
      const queue = new AsyncWriteQueue({ characters: adapter }, logger, { sleep: immediate })

      await queue.enqueue(job('characters', 'c1', {}))
      await queue.drain()

      expect(adapter).toHaveBeenCalledTimes(MAX_RETRIES + 1)
      expect(logger.error).toHaveBeenCalledTimes(1)
    })

    it('한 job의 재시도 소진이 워커를 죽이지 않고 후속 job을 처리한다', async () => {
      const seen: string[] = []
      const adapter = vi.fn<WriteAdapter>((id) => {
        seen.push(id)
        return id === 'bad'
          ? Promise.reject(new Error('일시적 네트워크 오류'))
          : Promise.resolve()
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })

      await queue.enqueue(job('characters', 'bad', {}))
      await queue.enqueue(job('characters', 'good', { v: 1 }))
      await queue.drain()

      expect(seen.filter((id) => id === 'good')).toHaveLength(1)
    })
  })

  describe('알 수 없는 collection', () => {
    it('어댑터가 없는 collection job은 재시도 없이 기록하고 폐기한다', async () => {
      const logger = { error: vi.fn(), info: vi.fn() }
      const queue = new AsyncWriteQueue({}, logger, { sleep: immediate })

      await queue.enqueue(job('unknownColl', 'x', {}))
      await queue.drain()

      expect(logger.error).toHaveBeenCalledTimes(1)
      expect(queue.pendingSize).toBe(0)
    })

    it('prototype 키(__proto__) collection은 hasOwn 가드로 폐기된다(어댑터 오인 없음)', async () => {
      const logger = { error: vi.fn(), info: vi.fn() }
      const queue = new AsyncWriteQueue({}, logger, { sleep: immediate })

      await queue.enqueue(job('__proto__', 'x', {}))
      await expect(queue.drain()).resolves.toBeUndefined()

      expect(logger.error).toHaveBeenCalledTimes(1)
      expect(queue.pendingSize).toBe(0)
    })
  })

  describe('evict (saveNow 협조 — pending 취소 + in-flight await)', () => {
    it('pending인 키를 evict하면 write되지 않고 취소된다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })

      // enqueue 직후(동기) pending에만 있고 워커는 microtask라 아직 시작 전.
      const enq = queue.enqueue(job('characters', 'c1', { gold: 1 }))
      await queue.evict('characters', 'c1')
      await enq
      await queue.drain()

      expect(adapter).not.toHaveBeenCalled()
      expect(queue.pendingSize).toBe(0)
    })

    it('in-flight인 키를 evict하면 그 write 완료를 await한 뒤 반환한다', async () => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      let done = false
      const adapter = vi.fn<WriteAdapter>(async () => {
        await gate
        done = true
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })

      await queue.enqueue(job('characters', 'c1', { gold: 1 }))
      await flush() // 워커가 in-flight로 가져가 gate에서 hang

      let evictSettled = false
      const evictP = queue.evict('characters', 'c1').then(() => {
        evictSettled = true
      })
      await Promise.resolve()
      expect(evictSettled).toBe(false) // in-flight write가 안 끝났으면 evict도 미완료

      release()
      await evictP
      expect(done).toBe(true) // in-flight write가 완료된 뒤 evict가 반환됐다
    })

    it('없는 키를 evict하면 즉시 반환한다(no-op)', async () => {
      const queue = new AsyncWriteQueue({}, NOOP_LOGGER, { sleep: immediate })
      await expect(queue.evict('characters', 'missing')).resolves.toBeUndefined()
    })

    it('회귀(deadlock): pending 키 evict가 capacity로 block된 enqueue를 깨운다', async () => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const adapter = vi.fn<WriteAdapter>(async () => {
        await gate
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
      })

      // in-flight 1건(a) — 워커가 가져가 gate에서 hang.
      await queue.enqueue(job('characters', 'a', {}))
      await flush()
      // pending 1건(stale b)로 capacity(1) 포화.
      await queue.enqueue(job('characters', 'b', { gold: 1 }))
      // 세 번째 enqueue(c)는 capacity로 block.
      let cSettled = false
      const eC = queue.enqueue(job('characters', 'c', {})).then(() => {
        cSettled = true
      })
      await Promise.resolve()
      expect(cSettled).toBe(false)

      // stale b를 evict — 슬롯이 비므로 block된 c가 깨어나야 한다(방치 시 deadlock).
      await queue.evict('characters', 'b')
      await eC
      expect(cSettled).toBe(true)

      release()
      await queue.drain()
      expect(queue.pendingSize).toBe(0)
    })
  })

  /**
   * 완료 프로토콜 — 큐가 job 종결을 onSettled(entry, outcome)로 통지한다.
   *
   * DirtyTracker의 수명 계약(checkout→ack/discard)은 "write가 언제 끝났는가"를 큐만 알기 때문에
   * 이 통지 없이는 성립하지 않는다. 통지가 빠지면 스냅샷이 inProgress에 영구 잔류하고(누수),
   * 반대로 실패 경로에서 통지가 빠지면 폐기된 스냅샷이 최신인 척 남아 재접속 hydrate가 이미
   * 버려진 값을 덮어쓴다. 그래서 성공·실패 **모든** 종결 경로를 개별 케이스로 고정한다.
   */
  describe('완료 프로토콜 (onSettled)', () => {
    /** onSettled 통지를 기록하는 스파이. */
    const settleSpy = (): Mock<OnWriteSettled> =>
      vi.fn<OnWriteSettled>()

    it('write 성공 시 onSettled(entry, "acked")를 정확히 1회 호출한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const onSettled = settleSpy()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        sleep: immediate,
        onSettled,
      })
      const entry = job('characters', 'c1', { gold: 10 })

      await queue.enqueue(entry)
      await queue.drain()

      expect(onSettled).toHaveBeenCalledTimes(1)
      // 인자는 enqueue된 엔트리와 **같은 참조**여야 한다 — tracker의 반납 조건이 참조 동일성이라
      // 복제본을 넘기면 ack이 조용한 no-op이 되어 스냅샷이 inProgress에 영구 잔류한다.
      expect(onSettled.mock.calls[0]?.[0]).toBe(entry)
      expect(onSettled.mock.calls[0]?.[1]).toBe('acked')
    })

    it('재시도 안에서 성공하면 통지는 여전히 acked 1회다(중간 실패는 통지하지 않는다)', async () => {
      let n = 0
      const adapter = vi.fn<WriteAdapter>(() => {
        n += 1
        return n < 3 ? Promise.reject(new Error('일시적 네트워크 오류')) : Promise.resolve()
      })
      const onSettled = settleSpy()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        sleep: immediate,
        onSettled,
      })

      await queue.enqueue(job('characters', 'c1', {}))
      await queue.drain()

      expect(adapter).toHaveBeenCalledTimes(3)
      expect(onSettled).toHaveBeenCalledTimes(1)
      expect(onSettled.mock.calls[0]?.[1]).toBe('acked')
    })

    it('permanent 에러(DocumentNotFoundError)는 discarded로 통지한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() =>
        Promise.reject(new DocumentNotFoundError('characters', 'c1')),
      )
      const onSettled = settleSpy()
      const queue = new AsyncWriteQueue({ characters: adapter }, { error: vi.fn(), info: vi.fn() }, {
        sleep: immediate,
        onSettled,
      })

      await queue.enqueue(job('characters', 'c1', {}))
      await queue.drain()

      expect(onSettled).toHaveBeenCalledTimes(1)
      expect(onSettled.mock.calls[0]?.[1]).toBe('discarded')
    })

    it('permanent 에러(ZodError)는 discarded로 통지한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.reject(new ZodError([])))
      const onSettled = settleSpy()
      const queue = new AsyncWriteQueue({ characters: adapter }, { error: vi.fn(), info: vi.fn() }, {
        sleep: immediate,
        onSettled,
      })

      await queue.enqueue(job('characters', 'c1', { gold: 'malformed' }))
      await queue.drain()

      expect(onSettled).toHaveBeenCalledTimes(1)
      expect(onSettled.mock.calls[0]?.[1]).toBe('discarded')
    })

    it('transient 재시도 소진은 discarded로 통지한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.reject(new Error('일시적 네트워크 오류')))
      const onSettled = settleSpy()
      const queue = new AsyncWriteQueue({ characters: adapter }, { error: vi.fn(), info: vi.fn() }, {
        sleep: immediate,
        onSettled,
      })

      await queue.enqueue(job('characters', 'c1', {}))
      await queue.drain()

      expect(adapter).toHaveBeenCalledTimes(MAX_RETRIES + 1)
      expect(onSettled).toHaveBeenCalledTimes(1)
      expect(onSettled.mock.calls[0]?.[1]).toBe('discarded')
    })

    it('어댑터 미발견 job도 discarded로 통지한다', async () => {
      const onSettled = settleSpy()
      const queue = new AsyncWriteQueue({}, { error: vi.fn(), info: vi.fn() }, { sleep: immediate, onSettled })

      await queue.enqueue(job('unknownColl', 'x', {}))
      await queue.drain()

      expect(onSettled).toHaveBeenCalledTimes(1)
      expect(onSettled.mock.calls[0]?.[1]).toBe('discarded')
    })

    it('주입 logger가 throw하는 경로도 discarded로 통지한다(안쪽 방어 경유)', async () => {
      const adapter = vi.fn<WriteAdapter>(() =>
        Promise.reject(new DocumentNotFoundError('characters', 'c1')),
      )
      const logger = {
        error: vi.fn(() => {
          throw new Error('logger 자체가 터진다')
        }),
        info: vi.fn(),
      }
      const onSettled = settleSpy()
      const queue = new AsyncWriteQueue({ characters: adapter }, logger, {
        sleep: immediate,
        onSettled,
      })

      await queue.enqueue(job('characters', 'c1', {}))
      await expect(queue.drain()).resolves.toBeUndefined()

      // 결과를 확정하지 못한 경로는 보수적으로 discarded다 — write 성공을 확인하지 못했는데
      // acked로 통지하면 아직 영속되지 않은 스냅샷이 tracker에서 사라진다.
      expect(onSettled).toHaveBeenCalledTimes(1)
      expect(onSettled.mock.calls[0]?.[1]).toBe('discarded')
    })

    /**
     * 스펙 §8.8 — 통지 콜백의 오류가 워커 루프를 죽이지 않는다.
     *
     * onSettled 구현체(SaveEngine.settle→tracker.ack)가 throw하면 그 job의 반납은 실패하지만,
     * 그 실패가 후속 job의 write까지 막으면 한 번의 콜백 버그가 전체 세이브 파이프라인을 정지시킨다.
     */
    it('§8.8: onSettled가 throw해도 워커가 죽지 않고 후속 job을 write·통지한다', async () => {
      const written: string[] = []
      const adapter = vi.fn<WriteAdapter>((id) => {
        written.push(id)
        return Promise.resolve()
      })
      const onSettled = vi.fn<(entry: DirtyEntry, outcome: WriteOutcome) => void>((entry) => {
        if (entry.id === 'bad') throw new Error('통지 처리기가 터진다')
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        sleep: immediate,
        onSettled,
      })

      await queue.enqueue(job('characters', 'bad', {}))
      await queue.enqueue(job('characters', 'good', {}))
      await expect(queue.drain()).resolves.toBeUndefined()

      expect(written).toEqual(['bad', 'good'])
      expect(onSettled).toHaveBeenCalledTimes(2)
    })

    it('§8.8: onSettled의 throw는 logger.error로 흔적을 남긴다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const error = vi.fn()
      const cause = new Error('통지 처리기가 터진다')
      const queue = new AsyncWriteQueue({ characters: adapter }, { error, info: vi.fn() }, {
        sleep: immediate,
        onSettled: () => {
          throw cause
        },
      })

      await queue.enqueue(job('characters', 'c1', {}))
      await expect(queue.drain()).resolves.toBeUndefined()

      expect(error).toHaveBeenCalledTimes(1)
      expect(error.mock.calls[0]?.[0]).toMatchObject({
        collection: 'characters',
        id: 'c1',
        outcome: 'acked',
        err: cause,
      })
    })

    /**
     * 통지 실패를 기록하려는 logger 자체가 throw하는 이중 고장.
     *
     * 이 파일의 소비자 계약은 실 logger 주입을 요구하는데, 그 logger가 고장 나 있을 수 있다.
     * 흔적 남기기에 실패하는 것까지는 감수하되 워커 루프는 살아 후속 job을 계속 write해야 한다 —
     * 로깅 실패가 세이브 파이프라인 전체를 정지시키면 고장의 크기가 부풀어 오른다.
     */
    it('§8.8: 통지 throw를 기록하려는 logger까지 throw해도 워커가 후속 job을 write한다', async () => {
      const written: string[] = []
      const adapter = vi.fn<WriteAdapter>((id) => {
        written.push(id)
        return Promise.resolve()
      })
      const error = vi.fn(() => {
        throw new Error('logger도 터진다')
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, { error, info: vi.fn() }, {
        sleep: immediate,
        onSettled: (entry) => {
          if (entry.id === 'bad') throw new Error('통지 처리기가 터진다')
        },
      })

      await queue.enqueue(job('characters', 'bad', {}))
      await queue.enqueue(job('characters', 'good', {}))
      await expect(queue.drain()).resolves.toBeUndefined()

      expect(written).toEqual(['bad', 'good'])
      expect(error).toHaveBeenCalledTimes(1)
    })

    it('onSettled 미주입이어도 write는 정상 동작한다(옵션)', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })

      await queue.enqueue(job('characters', 'c1', { gold: 1 }))
      await expect(queue.drain()).resolves.toBeUndefined()

      expect(adapter).toHaveBeenCalledTimes(1)
    })
  })

  /**
   * 같은 키의 최신 스냅샷 보존(D17).
   *
   * 스케줄러는 enqueue 수락을 기다리지 않고 발사하므로, backpressure로 늦게 수락을 받은 이전
   * 스냅샷이 그 사이 먼저 수락된 최신 스냅샷을 덮을 수 있다. 최종 값만 보면 이전·최신이 차례로
   * 쓰여도 통과하므로, 어댑터 호출 로그와 종결 통지 순서를 단정한다.
   */
  describe('같은 키 최신 스냅샷 보존 (seq, superseded)', () => {
    it('대기에서 늦게 깨어난 낮은 seq 엔트리는 먼저 수락된 최신을 덮지 않고 superseded로 끝난다', async () => {
      const log: string[] = []
      const adapter = vi.fn<WriteAdapter>((id, snapshot) => {
        log.push(`write:${id}:${JSON.stringify(snapshot)}`)
        return Promise.resolve()
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled: (entry, outcome) => {
          log.push(`settled:${entry.id}:${JSON.stringify(entry.snapshot)}:${outcome}`)
        },
      })
      const older = job('characters', 'x', { v: 1 })
      const newest = job('characters', 'x', { v: 2 })

      // 모두 동기로 진행한다 — 워커는 microtask로 시작하므로 그 전에 상황을 만든다.
      const filler = queue.enqueue(job('characters', 'f', {}))
      const olderP = queue.enqueue(older) // capacity 1이 차 있어 수락 대기
      expect(queue.waiterCount).toBe(1)
      void queue.evict('characters', 'f') // 슬롯이 비어 older가 깨우기 신호를 받는다(아직 미실행)
      const newestP = queue.enqueue(newest) // older보다 먼저 빈 슬롯을 차지해 즉시 수락된다
      expect(queue.pendingSize).toBe(1)
      log.push('accepted:x:{"v":2}')

      await queue.drain()
      await Promise.all([filler, olderP, newestP])

      // 이전 스냅샷은 한 번도 어댑터에 가지 않는다.
      expect(log).not.toContain('write:x:{"v":1}')
      expect(adapter).toHaveBeenCalledTimes(1)
      expect(adapter).toHaveBeenCalledWith('x', { v: 2 })
      // older의 종결은 superseded이고, 그 통지는 최신 수락 뒤에 기록된다.
      const supersededAt = log.indexOf('settled:x:{"v":1}:superseded')
      expect(supersededAt).toBeGreaterThan(log.indexOf('accepted:x:{"v":2}'))
      expect(log).toContain('settled:x:{"v":2}:acked')
      expect(queue.waiterCount).toBe(0)
      expect(queue.awaitingAcceptanceCount).toBe(0)
    })

    it('같은 키에 더 높은 seq가 이미 수락돼 있으면 대기 없이 들어온 낮은 seq도 superseded로 끝난다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        sleep: immediate,
        onSettled,
      })
      const older = job('characters', 'x', { v: 1 })
      const newest = job('characters', 'x', { v: 2 })

      const enqueues = [queue.enqueue(newest), queue.enqueue(older)]
      await queue.drain()
      await Promise.all(enqueues)

      expect(adapter).toHaveBeenCalledTimes(1)
      expect(adapter).toHaveBeenCalledWith('x', { v: 2 })
      expect(onSettled).toHaveBeenCalledWith(older, 'superseded')
      expect(onSettled).toHaveBeenCalledWith(newest, 'acked')
      expect(onSettled).toHaveBeenCalledTimes(2)
    })

    it('키의 작업이 모두 끝나면 seq 기록을 지운다(이후 같은 키는 다시 수락된다)', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })
      // seq 기록이 남아 있었다면 낮은 seq라 superseded로 걸러졌을 엔트리.
      const earlierMade = job('characters', 'x', { v: 1 })
      const laterMade = job('characters', 'x', { v: 2 })

      await queue.enqueue(laterMade)
      await queue.drain()
      await queue.enqueue(earlierMade)
      await queue.drain()

      expect(adapter.mock.calls).toEqual([
        ['x', { v: 2 }],
        ['x', { v: 1 }],
      ])
    })

    /**
     * 활동 카운터 균형(evict 경로) — evict가 pending의 최신을 빼도, 수락 대기 중인 이전 엔트리가
     * 그 키의 활동으로 남아 있으므로 seq 기록이 지워지면 안 된다. 카운터를 과하게 빼면 기록이
     * 사라져 이전 엔트리가 수락되고 낡은 스냅샷이 저장소에 간다.
     */
    it('evict로 최신이 빠져도 수락 대기 중인 이전 엔트리는 superseded로 끝난다(활동 카운터 균형)', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled,
      })
      const older = job('characters', 'x', { v: 1 })
      const newest = job('characters', 'x', { v: 2 })

      const pF = queue.enqueue(job('characters', 'f', {}))
      const pOlder = queue.enqueue(older) // capacity 대기
      void queue.evict('characters', 'f') // older가 깨우기 신호를 받는다(미실행)
      const pNewest = queue.enqueue(newest) // 빈 슬롯을 먼저 차지해 수락된다
      void queue.evict('characters', 'x') // 최신을 pending에서 뺀다(saveNow 협조 경로)

      await queue.drain()
      await Promise.all([pF, pOlder, pNewest])

      expect(onSettled).toHaveBeenCalledWith(older, 'superseded')
      expect(adapter).not.toHaveBeenCalledWith('x', { v: 1 })
      expect(queue.awaitingAcceptanceCount).toBe(0)
    })

    /**
     * 활동 카운터 균형(coalescing 경로) — 같은 burst에서 최신이 더 최신으로 덮여도(밀려난 엔트리의
     * 활동만 닫힌다) 이전 엔트리가 깨어날 때까지 seq 기록이 남아야 한다. 이전 엔트리가 최신 write
     * 종결 **뒤**에 깨어나도록 다른 키 대기자 둘을 앞에 세운다 — 그래야 in-flight 활동이 카운터
     * 과감소를 가리지 않는다.
     */
    it('coalescing으로 최신이 더 최신에 밀려도 늦게 깨어난 이전 엔트리는 superseded로 끝난다(활동 카운터 균형)', async () => {
      const written: string[] = []
      const adapter = vi.fn<WriteAdapter>((id, snapshot) => {
        written.push(`${id}:${JSON.stringify(snapshot)}`)
        return Promise.resolve()
      })
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled,
      })
      const older = job('characters', 'x', { v: 1 })

      const pF = queue.enqueue(job('characters', 'f', {}))
      const pW1 = queue.enqueue(job('characters', 'w1', {})) // 대기 1
      const pW2 = queue.enqueue(job('characters', 'w2', {})) // 대기 2
      const pOlder = queue.enqueue(older) // 대기 3
      void queue.evict('characters', 'f') // w1이 깨우기 신호를 받는다(미실행)
      const pNewer = queue.enqueue(job('characters', 'x', { v: 2 })) // 빈 슬롯을 먼저 차지
      const pNewest = queue.enqueue(job('characters', 'x', { v: 3 })) // 같은 burst에서 coalescing
      expect(queue.pendingSize).toBe(1)

      await queue.drain()
      await Promise.all([pF, pW1, pW2, pOlder, pNewer, pNewest])

      expect(onSettled).toHaveBeenCalledWith(older, 'superseded')
      expect(written).not.toContain('x:{"v":1}')
      expect(written).not.toContain('x:{"v":2}')
      expect(written.filter((w) => w.startsWith('x:'))).toEqual(['x:{"v":3}'])
      expect(written).toEqual(expect.arrayContaining(['w1:{}', 'w2:{}']))
      expect(queue.awaitingAcceptanceCount).toBe(0)
    })

    /**
     * 슬롯 승계 — 깨어난 대기자가 superseded로 끝나면 자기가 받은 빈 슬롯을 다음 대기자에게
     * 넘겨야 한다. 넘기지 않으면 워커가 일을 마친 뒤 남은 대기자를 깨울 경로가 없어 영구 대기한다.
     * 이 테스트는 drain을 부르지 않고 단정한다 — drain의 구조 깨우기가 승계 누락을 가리지 않게 한다.
     */
    it('깨어난 대기자가 superseded로 끝나면 슬롯을 다음 대기자에게 넘긴다(drain 없이 모두 수락)', async () => {
      let openBlocker!: () => void
      const blockerGate = new Promise<void>((resolve) => {
        openBlocker = resolve
      })
      const written: string[] = []
      const adapter = vi.fn<WriteAdapter>(async (id, snapshot) => {
        written.push(`${id}:${JSON.stringify(snapshot)}`)
        if (id === 'blocker') await blockerGate
      })
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled,
      })

      const pBlocker = queue.enqueue(job('characters', 'blocker', {}))
      await flush() // 워커가 blocker를 in-flight로 가져가 게이트에 걸린다
      const pF = queue.enqueue(job('characters', 'f', {})) // pending 1 = capacity
      const mOld = job('characters', 'm', { v: 1 })
      const pA = queue.enqueue(job('characters', 'a', {}))
      const pMOld = queue.enqueue(mOld)
      const pC = queue.enqueue(job('characters', 'c', {}))
      expect(queue.waiterCount).toBe(3)
      expect(queue.awaitingAcceptanceCount).toBe(3)

      void queue.evict('characters', 'f') // a가 깨우기 신호를 받는다
      const pMNew = queue.enqueue(job('characters', 'm', { v: 2 })) // a보다 먼저 슬롯을 차지한다
      await flush() // a는 슬롯이 이미 차 있어 다시 잠든다(기존 while 재확인)
      expect(queue.waiterCount).toBe(3)

      openBlocker()
      for (let i = 0; i < 5; i += 1) await flush()

      // m 최신 수락 뒤 깨어난 mOld는 superseded로 끝나고, 그 슬롯이 c→a로 이어진다.
      expect(written).not.toContain('m:{"v":1}')
      expect(written).toEqual(expect.arrayContaining(['blocker:{}', 'm:{"v":2}', 'c:{}', 'a:{}']))
      expect(onSettled).toHaveBeenCalledWith(mOld, 'superseded')
      expect(queue.waiterCount).toBe(0)
      expect(queue.awaitingAcceptanceCount).toBe(0)
      expect(queue.pendingSize).toBe(0)
      await Promise.all([pBlocker, pF, pA, pMOld, pC, pMNew])
    })
  })

  /**
   * 키별 seq floor — fence open 시점에 이미 checkout된(큐 경로에 있는) 옛 엔트리를 닫는다.
   * floor 이하 seq는 수락 시점(대기에서 깨어난 뒤 포함)에 superseded로 끝난다.
   */
  describe('키별 seq floor (setFloor)', () => {
    it('수락 대기 중인 엔트리 seq 이하로 floor를 세우면 대기 해제 시 superseded로 끝나고 write는 0건이다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled,
      })
      const filler = job('characters', 'f', {})
      const stale = job('characters', 'x', { v: 1 })

      const pF = queue.enqueue(filler)
      const pStale = queue.enqueue(stale) // capacity 1이 차 있어 수락 대기
      expect(queue.waiterCount).toBe(1)
      expect(queue.hasActivity('characters', 'x')).toBe(true)

      queue.setFloor('characters', 'x', stale.seq)
      await queue.drain()
      await Promise.all([pF, pStale])

      expect(adapter).not.toHaveBeenCalledWith('x', expect.anything())
      expect(onSettled).toHaveBeenCalledWith(stale, 'superseded')
      expect(queue.hasActivity('characters', 'x')).toBe(false)
    })

    it('활동이 0인 키에 setFloor하면 floor를 만들지 않는다(이후 낮은 seq 엔트리도 정상 수락)', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })
      const earlier = job('characters', 'x', { v: 1 })
      expect(queue.hasActivity('characters', 'x')).toBe(false)

      queue.setFloor('characters', 'x', earlier.seq + 100)
      await queue.enqueue(earlier)
      await queue.drain()

      expect(adapter).toHaveBeenCalledWith('x', { v: 1 })
    })

    it('seq가 undefined면 floor를 만들지 않는다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled,
      })
      const waiting = job('characters', 'x', { v: 1 })
      const pF = queue.enqueue(job('characters', 'f', {}))
      const pX = queue.enqueue(waiting)

      queue.setFloor('characters', 'x', undefined)
      await queue.drain()
      await Promise.all([pF, pX])

      expect(onSettled).toHaveBeenCalledWith(waiting, 'acked')
    })

    it('활동이 0이 되면 floor를 지운다(이후 옛 floor 이하 seq도 정상 write)', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled,
      })
      // floor 판정에 걸렸을 낮은 seq 엔트리를 미리 만들어 둔다.
      const madeEarlier = job('characters', 'x', { v: 'later-write' })
      const stale = job('characters', 'x', { v: 'stale' })
      const pF = queue.enqueue(job('characters', 'f', {}))
      const pStale = queue.enqueue(stale)
      queue.setFloor('characters', 'x', stale.seq)
      await queue.drain()
      await Promise.all([pF, pStale])
      expect(onSettled).toHaveBeenCalledWith(stale, 'superseded')
      expect(queue.hasActivity('characters', 'x')).toBe(false)

      await queue.enqueue(madeEarlier)
      await queue.drain()

      expect(adapter).toHaveBeenCalledWith('x', { v: 'later-write' })
      expect(onSettled).toHaveBeenCalledWith(madeEarlier, 'acked')
    })

    it('floor보다 큰 seq 엔트리는 정상 수락돼 write된다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled,
      })
      const stale = job('characters', 'x', { v: 1 })
      const pF = queue.enqueue(job('characters', 'f', {}))
      const pStale = queue.enqueue(stale)
      queue.setFloor('characters', 'x', stale.seq)
      const fresh = job('characters', 'x', { v: 2 })
      const pFresh = queue.enqueue(fresh)

      await queue.drain()
      await Promise.all([pF, pStale, pFresh])

      expect(onSettled).toHaveBeenCalledWith(stale, 'superseded')
      expect(onSettled).toHaveBeenCalledWith(fresh, 'acked')
      expect(adapter.mock.calls.filter(([id]) => id === 'x')).toEqual([['x', { v: 2 }]])
    })

    it('더 작은 값으로 다시 setFloor해도 기존의 큰 floor를 유지한다', async () => {
      const adapter = vi.fn<WriteAdapter>(() => Promise.resolve())
      const onSettled = vi.fn<OnWriteSettled>()
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
        onSettled,
      })
      const low = job('characters', 'x', { v: 1 })
      const pF = queue.enqueue(job('characters', 'f', {}))
      const pLow = queue.enqueue(low)

      queue.setFloor('characters', 'x', low.seq)
      queue.setFloor('characters', 'x', low.seq - 1)
      await queue.drain()
      await Promise.all([pF, pLow])

      expect(onSettled).toHaveBeenCalledWith(low, 'superseded')
    })
  })

  describe('drain', () => {
    it('pending이 없으면 즉시 반환한다', async () => {
      const queue = new AsyncWriteQueue({}, NOOP_LOGGER, { sleep: immediate })
      await expect(queue.drain()).resolves.toBeUndefined()
    })

    it('drain은 모든 pending write 완료를 await하고 반환 후 큐가 빈다', async () => {
      const written: string[] = []
      const adapter = vi.fn<WriteAdapter>((id) => {
        written.push(id)
        return Promise.resolve()
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, { sleep: immediate })

      const enqueues = [
        queue.enqueue(job('characters', 'a', {})),
        queue.enqueue(job('characters', 'b', {})),
        queue.enqueue(job('characters', 'c', {})),
      ]
      await queue.drain()
      await Promise.all(enqueues)

      expect(written.sort()).toEqual(['a', 'b', 'c'])
      expect(queue.pendingSize).toBe(0)
    })

    /**
     * 수락 대기 카운터는 대기열 길이가 아니다 — 깨우기 신호를 받아 대기열에서 빠졌지만 아직
     * 실행되지 않은 enqueue도 센다. 대기열 길이만 보면 그 창에서 drain이 빈 큐로 오판해 반환하고,
     * 셧다운 뒤에 수락된 write가 유실된다.
     */
    it('깨우기 신호를 받았지만 아직 실행되지 않은 enqueue가 있으면 drain이 반환하지 않는다', async () => {
      const written: string[] = []
      const adapter = vi.fn<WriteAdapter>((id) => {
        written.push(id)
        return Promise.resolve()
      })
      const queue = new AsyncWriteQueue({ characters: adapter }, NOOP_LOGGER, {
        capacity: 1,
        sleep: immediate,
      })

      const pF = queue.enqueue(job('characters', 'f', {}))
      const pB = queue.enqueue(job('characters', 'b', {})) // capacity 대기
      void queue.evict('characters', 'f') // b가 깨우기 신호를 받는다(대기열에서 빠짐, 미실행)
      expect(queue.waiterCount).toBe(0)
      expect(queue.awaitingAcceptanceCount).toBe(1)

      let writtenAtDrain: string[] | null = null
      await queue.drain().then(() => {
        writtenAtDrain = [...written]
      })

      expect(writtenAtDrain).toEqual(['b'])
      expect(queue.awaitingAcceptanceCount).toBe(0)
      await Promise.all([pF, pB])
    })
  })
})
