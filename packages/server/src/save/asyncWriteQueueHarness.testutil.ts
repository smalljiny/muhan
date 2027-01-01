/**
 * AsyncWriteQueue가 DB에 닿지 못하는 동안의 시험 대역 — 어댑터의 실패와 시각을 시험이 정하고,
 * 시도, 저장, 통지의 순서를 짧은 이름(`<id><v>`)으로 기록한다.
 */
import { vi } from 'vitest'
import { AsyncWriteQueue, type WriteOutcome } from './asyncWriteQueue.js'
import type { DirtyEntry } from './dirtyTracker.js'
import type { SaveLogger } from './logger.js'
import { ManualTimers } from './manualTimers.testutil.js'

/** 쉬는 간격의 상한(ms) — 이만큼 옮기면 어느 쉬기든 끝난다. */
export const LONGEST_PAUSE_MS = 10_000

/** 포기한 엔트리마다 남는 로그의 메시지 — 기다림의 로그와 가려 센다. */
const GIVE_UP_MESSAGE = '종료 시한이 지나도록 DB에 닿지 못해 저장을 버린다'

/** 대역 어댑터가 받는 컬렉션. */
export const COLLECTION = 'characters'

/** 스냅샷에만 들어 있는 글자 — 로그에 게임 내용이 새는지 본다. */
export const SNAPSHOT_MARK = '스냅샷에만-있는-글자'

/** 남은 마이크로태스크를 모두 돌린다(워커 진행 관찰용). */
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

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
export function makeHarness(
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

export type Harness = ReturnType<typeof makeHarness>
