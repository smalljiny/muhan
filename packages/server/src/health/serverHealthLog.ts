/**
 * 서버 상태 기록. 월드 틱 60번(약 1분)마다 로그 한 줄을 남긴다.
 *
 * 타이머를 따로 두지 않고 WorldClock의 `onTickMeasured`로 불리므로, 월드 시계가 멈추면 기록도 멈춘다.
 * 줄에는 수와 시간만 담고 이름, 계정, 주소는 담지 않는다. 값은 모두 `deps`로 받는다.
 */

import type { TickTiming } from '../world/worldClock.js'

/** 한 줄을 남길 때까지 모으는 틱의 수. */
const TICKS_PER_LINE = 60

/** 지연이나 걸린 시간의 최댓값이 이 값(ms) 이상이면 경고로 남긴다. 틱 하나를 통째로 놓친 크기다. */
const WARN_THRESHOLD_MS = 1000

const BYTES_PER_MIB = 1024 * 1024

interface ServerHealthLogger {
  info(fields: Record<string, unknown>, message: string): void
  warn(fields: Record<string, unknown>, message: string): void
}

/** 로거와, 줄을 남길 때마다 한 번씩 부르는 읽기 함수들. */
interface ServerHealthLogDeps {
  readonly logger: ServerHealthLogger
  /** 프로세스가 뜬 뒤의 초. */
  readonly uptimeSec: () => number
  /** 열린 게임 소켓의 수. 캐릭터를 고르는 사람도 든다. */
  readonly connections: () => number
  /** 월드에 있는 캐릭터의 수. 끊겨서 다시 붙기를 기다리는 사람도 든다. */
  readonly characters: () => number
  /** 몬스터별 원장의 수. */
  readonly creatureLedgers: () => number
  /** 저장 큐에서 기다리는 저장의 수. */
  readonly savesWaiting: () => number
  /** 메모리 사용량(바이트). */
  readonly memoryUsage: () => { rss: number; heapUsed: number }
}

/** 한 줄을 남길 때까지 모은 값. */
interface TickWindow {
  readonly ticks: number
  readonly lagMaxMs: number
  readonly durationMaxMs: number
}

const EMPTY_WINDOW: TickWindow = { ticks: 0, lagMaxMs: 0, durationMaxMs: 0 }

/**
 * 틱마다 부를 기록 함수를 만든다. 값을 읽거나 로그를 남기다 난 오류는 잡지 않고 그대로 내보낸다
 * (WorldClock이 받아 로그로 남긴다).
 */
export function createServerHealthLog(deps: ServerHealthLogDeps): (timing: TickTiming) => void {
  let collected = EMPTY_WINDOW

  return ({ lagMs, durationMs }) => {
    collected = {
      ticks: collected.ticks + 1,
      lagMaxMs: Math.max(collected.lagMaxMs, lagMs),
      durationMaxMs: Math.max(collected.durationMaxMs, durationMs),
    }
    if (collected.ticks < TICKS_PER_LINE) return

    const { lagMaxMs, durationMaxMs } = collected
    // 아래에서 던져도 다음 1분이 새로 시작하도록 읽고 남기기 전에 비운다.
    collected = EMPTY_WINDOW
    writeLine(deps, lagMaxMs, durationMaxMs)
  }
}

function writeLine(deps: ServerHealthLogDeps, lagMaxMs: number, durationMaxMs: number): void {
  const memory = deps.memoryUsage()
  const fields = {
    event: 'server.health',
    uptimeSec: Math.floor(deps.uptimeSec()),
    tickLagMaxMs: Math.round(lagMaxMs),
    tickDurationMaxMs: Math.round(durationMaxMs),
    connections: deps.connections(),
    characters: deps.characters(),
    creatureLedgers: deps.creatureLedgers(),
    savesWaiting: deps.savesWaiting(),
    rssMb: Math.round(memory.rss / BYTES_PER_MIB),
    heapUsedMb: Math.round(memory.heapUsed / BYTES_PER_MIB),
  }
  const level = Math.max(lagMaxMs, durationMaxMs) >= WARN_THRESHOLD_MS ? 'warn' : 'info'
  deps.logger[level](fields, '서버 상태')
}
