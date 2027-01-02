/**
 * DB에 닿지 못하는 동안의 기다림 — AsyncWriteQueue가 언제 다시 시도할지와 그동안의 로그를 맡는다.
 *
 * 큐는 쓰기의 결과만 알린다. 닿지 못했으면 `failed`, 쓰기가 성공했거나 DB가 답한 오류가 났으면
 * `reached`, 다시 시도하기 전에 `pause`를 부른다. 쉬기를 끝까지 기다리지 않으려면 `wake`를 부른다.
 * 간격, 멈춘 시각, 마지막 로그 시각은 이 클래스만 안다.
 *
 * logger의 throw는 여기서 삼킨다. `reached`는 쓰기가 성공한 직후에 불리므로, 밖으로 던지면 저장된
 * 엔트리가 폐기로 통지된다.
 */

import type { DirtyEntry } from './dirtyTracker.js'
import type { SaveLogger } from './logger.js'

/** 첫 쉬기의 길이(ms). 이어서 실패할 때마다 두 배로 늘린다. */
const FIRST_PAUSE_MS = 1_000

/** 쉬기의 상한(ms). 시도 하나가 이미 서버 선택 시한(5초)을 기다리므로 더 늘리지 않는다. */
const MAX_PAUSE_MS = 10_000

/** 멈춰 있다는 로그를 되풀이하는 간격(ms). 다음에 실패한 시도에서 남긴다. */
const STALLED_LOG_INTERVAL_MS = 60_000

/** 타이머 seam — ms 뒤 onFire를 부르고, 그 타이머를 지우는 함수를 돌려준다. */
export type StartTimer = (ms: number, onFire: () => void) => () => void

/** 기본 타이머 — 실제 setTimeout. */
export const realStartTimer: StartTimer = (ms, onFire) => {
  const timer = setTimeout(onFire, ms)
  return () => clearTimeout(timer)
}

/** 이어지고 있는 기다림의 시각들. */
interface Stall {
  readonly startedAt: number
  readonly lastLoggedAt: number
}

export class DbOutage {
  private stall: Stall | null = null
  private nextPauseMs = FIRST_PAUSE_MS
  /** 쉬는 중이면 그 쉬기를 바로 끝내는 함수, 아니면 null. */
  private endPause: (() => void) | null = null

  constructor(
    private readonly logger: SaveLogger,
    private readonly now: () => number,
    private readonly startTimer: StartTimer,
  ) {}

  /**
   * 시도가 DB에 닿지 못했음을 알린다. 기다림이 시작될 때 한 번, 그 뒤로는 마지막 로그에서 60초 이상
   * 지난 실패에서만 로그를 남긴다. 게임 내용(스냅샷)은 담지 않는다.
   */
  failed(error: unknown, entry: DirtyEntry, pending: number): void {
    const now = this.now()
    const context = { err: error, collection: entry.collection, id: entry.id, pending }
    if (this.stall === null) {
      this.stall = { startedAt: now, lastLoggedAt: now }
      this.log('error', context, 'DB에 닿지 못해 저장을 멈추고 기다린다')
      return
    }
    if (now - this.stall.lastLoggedAt < STALLED_LOG_INTERVAL_MS) return
    const { startedAt } = this.stall
    this.stall = { startedAt, lastLoggedAt: now }
    this.log('error', { ...context, stalledMs: now - startedAt }, 'DB에 닿지 못해 저장이 멈춰 있다')
  }

  /** DB에 닿았음을 알린다. 간격을 처음으로 되돌리고, 기다리던 중이었으면 로그를 남긴다. */
  reached(): void {
    this.nextPauseMs = FIRST_PAUSE_MS
    if (this.stall === null) return
    const { startedAt } = this.stall
    this.stall = null
    this.log('info', { stalledMs: this.now() - startedAt }, 'DB에 다시 닿아 저장을 이어 간다')
  }

  /** 다음 시도 전에 쉰다. 부를 때마다 간격이 두 배로 늘고 상한에서 멈춘다. */
  pause(): Promise<void> {
    const ms = this.nextPauseMs
    this.nextPauseMs = Math.min(ms * 2, MAX_PAUSE_MS)
    return new Promise((resolve) => {
      const cancelTimer = this.startTimer(ms, () => {
        this.endPause = null
        resolve()
      })
      this.endPause = () => {
        this.endPause = null
        cancelTimer()
        resolve()
      }
    })
  }

  /** 쉬는 중이면 타이머를 지우고 곧바로 끝낸다. 쉬는 중이 아니면 아무것도 하지 않는다. */
  wake(): void {
    this.endPause?.()
  }

  private log(level: keyof SaveLogger, context: Record<string, unknown>, message: string): void {
    try {
      this.logger[level](context, message)
    } catch {
      // logger가 고장 나도 저장은 이어져야 한다(파일 상단 참조).
    }
  }
}
