/**
 * 1Hz 단일 월드 틱 소스 — 게임 전역 케이던스의 단일 출처.
 *
 * 서버 전체가 개별 setInterval을 흩뿌리지 않고 이 WorldClock 하나가 1초 케이던스로 단조 tick
 * 카운터를 굴린다. 등록된 각 슬롯은 자신의 intervalSec를 선언하고, WorldClock은 modulo 게이트
 * (`tickSec % intervalSec === 0`)로 해당 슬롯의 실행 시점만 걸러 호출한다. 즉 서로 다른 주기
 * (매초·N초)의 주기 작업을 하나의 단조 tick 위에 얹는 프레임워크다.
 *
 * 틱 기준: 카운터는 initialTick(기본 0)에서 시작해 1초마다 1씩 오른다. 운영 부트는 epoch 초
 * (bootTickFromEpochMs에 부팅 시각을 넣은 값)를 initialTick으로 넘겨, 재시작한 프로세스의 틱이 이전 프로세스의 틱
 * 이상이 되게 한다(저장된 until과 같은 기준). 카운터는 실제 시각을 부팅 때 한 번만 읽고 매 tick에는 읽지 않는다 —
 * 이벤트 루프 지연으로 초가 건너뛰면 modulo 게이트 슬롯이 실행되지 않을 수 있기 때문이다.
 *
 * 틱 재기: onTickMeasured를 주면 틱마다 단조 시계(nowMs)를 따로 읽어 지연과 걸린 시간을 넘긴다. 이 시각은
 * 카운터에 쓰지 않는다. 콜백이 없으면 시계를 읽지 않는다. 슬롯은 자기가 도는 틱의 걸린 시간을 잴 수 없어
 * 재기를 슬롯으로 만들지 않았다.
 *
 * 슬롯 격리: 한 슬롯의 run이 throw해도 try/catch로 잡아 logger로 기록하고 다음 슬롯을 계속
 * 호출한다. 한 슬롯의 실패가 틱 전체나 형제 슬롯을 죽이지 않는다.
 *
 * 이 모듈은 순수 프레임워크다(YAGNI). 실 슬롯(게임시각·몬스터 tick·출구 타이머·random 스폰·
 * health-pulse 등)은 이 모듈이 알지 못하며, 부트 조립(`index.ts`)이 register로 연결한다. 이 모듈의
 * 단위 테스트는 fake 슬롯으로 프레임워크 동작만 검증한다.
 *
 * clock seam: 전역 setInterval/clearInterval을 직접 부르지 않고 주입된 SchedulerClock을 통해
 * 호출한다(../util/clock.js 단일 출처). 테스트는 FakeClock을 주입해 tick을 수동 실행한다.
 */

import { defaultClock, type SchedulerClock, type IntervalHandle } from '../util/clock.js'

/**
 * 월드 틱에 얹히는 주기 작업 슬롯. intervalSec마다(정확히는 tickSec % intervalSec === 0인 틱)
 * run이 현재 tickSec와 함께 호출된다.
 */
export interface WorldTickSlot {
  readonly name: string
  readonly intervalSec: number
  run(tickSec: number): void
}

/** 슬롯과 재기 콜백의 실패를 기록하는 최소 logger seam(console 금지 — save/logger.ts 관례 미러). */
export interface WorldTickLogger {
  error(ctx: Record<string, unknown>, msg: string): void
}

/** 틱 하나를 잰 값(밀리초). */
export interface TickTiming {
  /** 앞 틱이 시작한 때부터 이 틱이 시작할 때까지에서 1초를 뺀 값(음수면 0). start() 뒤의 첫 틱은 0이다. */
  readonly lagMs: number
  /** 이 틱의 슬롯을 모두 부르는 데 걸린 시간. */
  readonly durationMs: number
}

/** 틱 간격(ms). interval을 거는 값이자 지연을 셈하는 기준이다. */
const TICK_INTERVAL_MS = 1000

/** 아무것도 하지 않는 logger. 생성자 기본값·조용한 방어용으로만 노출한다. */
const NOOP_WORLD_TICK_LOGGER: WorldTickLogger = { error: () => undefined }

/** WorldClock 생성 옵션. */
export interface WorldClockOptions {
  /** tick seam(기본 defaultClock — 전역 setInterval/clearInterval). */
  readonly clock?: SchedulerClock
  /** 슬롯과 재기 콜백의 실패 logger(기본 NOOP_WORLD_TICK_LOGGER). */
  readonly logger?: WorldTickLogger
  /** 카운터 시작값(초, 0 이상 정수 — 기본 0). 첫 tick은 initialTick + 1이다. */
  readonly initialTick?: number
  /** 틱 재기용 단조 시계(ms, 기본 performance.now). onTickMeasured가 있을 때만 읽는다. */
  readonly nowMs?: () => number
  /** 틱마다 슬롯을 모두 부른 뒤 잰 값으로 한 번 부른다. 던져도 로그만 남기고 틱은 계속한다. */
  readonly onTickMeasured?: (timing: TickTiming) => void
}

/** epoch 밀리초를 부트 틱(epoch 초, 내림)으로 바꾼다. 운영 부트의 initialTick 시드 계산용 순수 함수. */
export function bootTickFromEpochMs(epochMs: number): number {
  return Math.floor(epochMs / 1000)
}

export class WorldClock {
  private readonly clock: SchedulerClock
  private readonly logger: WorldTickLogger
  private readonly nowMs: () => number
  private readonly onTickMeasured: ((timing: TickTiming) => void) | undefined
  private readonly slots = new Set<WorldTickSlot>()

  /** 활성 interval 핸들(정지 상태면 null). */
  private handle: IntervalHandle | null = null
  /** 단조 tick 카운터(초). runSlots에서 호출 전 pre-increment → 첫 tick=initialTick+1. */
  private tickCounter: number
  /** 앞 틱이 시작한 때(nowMs 기준). 재지 않거나 start() 뒤 아직 틱이 없으면 null. */
  private previousTickStartMs: number | null = null

  constructor(options: WorldClockOptions = {}) {
    this.clock = options.clock ?? defaultClock
    this.logger = options.logger ?? NOOP_WORLD_TICK_LOGGER
    this.nowMs = options.nowMs ?? (() => performance.now())
    this.onTickMeasured = options.onTickMeasured
    const initialTick = options.initialTick ?? 0
    if (!Number.isInteger(initialTick) || initialTick < 0) {
      throw new RangeError(`initialTick은 0 이상 정수여야 한다: ${initialTick}`)
    }
    this.tickCounter = initialTick
  }

  /** 실행 중이면 true(테스트·검사용). */
  get running(): boolean {
    return this.handle !== null
  }

  /**
   * 현재 단조 tick 카운터(초)를 반환한다(read-only). 슬롯의 `now` 도메인 단일 출처 —
   * onRoomEntered의 activate/respawn `now`가 creatureTick의 tickSec와 동일 tick 도메인이어야
   * 재생 소급 baseline 비교(Story 3)가 성립하므로, 조립 지점이 `() => worldClock.currentTick()`을
   * 훅 `now`로 주입한다. 시작 전·정지 상태에서도 마지막 tick 값을 그대로 노출한다.
   */
  currentTick(): number {
    return this.tickCounter
  }

  /**
   * 슬롯을 등록하고 해제 함수를 반환한다. 해제 함수는 그 슬롯만 제거하며(다른 슬롯 무영향)
   * 여러 번 호출해도 안전하다.
   */
  register(slot: WorldTickSlot): () => void {
    this.slots.add(slot)
    return () => {
      this.slots.delete(slot)
    }
  }

  /** 1Hz interval을 건다. 이미 arm돼 있으면 재-arm하지 않는다. */
  start(): void {
    if (this.handle !== null) return
    // 멈춰 있던 시간을 지연으로 잡지 않도록 앞 틱의 시각을 잊는다.
    this.previousTickStartMs = null
    this.handle = this.clock.setInterval(() => this.onTick(), TICK_INTERVAL_MS)
  }

  /** interval을 해제한다. 정지 상태에서 호출해도 안전한 no-op이다. */
  stop(): void {
    if (this.handle === null) return
    this.clock.clearInterval(this.handle)
    this.handle = null
  }

  /** interval 콜백. 슬롯을 돌리고, onTickMeasured가 있으면 그 틱을 재어 넘긴다. */
  private onTick(): void {
    const onTickMeasured = this.onTickMeasured
    if (onTickMeasured === undefined) {
      this.runSlots()
      return
    }

    const startMs = this.nowMs()
    const previousMs = this.previousTickStartMs
    // 슬롯이 stop()과 start()를 부르면 start()가 비운 값이 남아야 하므로 슬롯보다 먼저 바꾼다.
    this.previousTickStartMs = startMs
    this.runSlots()

    const lagMs = previousMs === null ? 0 : Math.max(0, startMs - previousMs - TICK_INTERVAL_MS)
    try {
      const durationMs = this.nowMs() - startMs
      onTickMeasured({ lagMs, durationMs })
    } catch (err) {
      this.logger.error({ err }, '월드 틱 재기 콜백 실행 실패')
    }
  }

  /**
   * 단조 tick 카운터를 pre-increment로 올리고, modulo 게이트를 통과한 슬롯만
   * run한다. 슬롯 컬렉션은 순회 중 해제에 안전하도록 스냅샷([...slots])을 떠 순회하며, 각 run의
   * throw를 catch해 logger로 기록하고 다음 슬롯을 계속 호출한다(격리).
   */
  private runSlots(): void {
    const tickSec = ++this.tickCounter
    for (const slot of [...this.slots]) {
      if (tickSec % slot.intervalSec !== 0) continue
      try {
        slot.run(tickSec)
      } catch (err) {
        this.logger.error({ slot: slot.name, err }, '월드 틱 슬롯 실행 실패')
      }
    }
  }
}
