import type { WorldTickSlot } from './worldClock.js'

/** health-pulse 처리기. 월드 시계의 tickSec을 그대로 받는다. */
export type HealthPulseHandler = (tickSec: number) => void

/**
 * health-pulse 지연 바인딩 슬롯 — world 레이어가 ws·combat 레이어를 import하지 않고도
 * 나중에 조립된 플레이어 health-pulse 처리기로 1Hz 월드 tick 슬롯을 위임하게 한다.
 *
 * ## 왜 지연 바인딩인가
 * 월드 시계와 슬롯 목록은 boot 시점에 만들어지지만, 실 health-pulse 처리기는 전송 함수(세션·송신
 * 계층)가 갖춰지는 `registerWebsocket` 조립 단계에서야 만들 수 있다. 슬롯을 먼저 월드 시계에 넘기고,
 * 처리기(`ws/healthPulseWiring.ts`)가 준비되면 `bind`로 꽂는다. 레이어 규약상 world 레이어는 ws·combat
 * 레이어를 import하지 않으므로
 * 이 파일은 `world/worldClock.ts`가 소유한 `WorldTickSlot` 타입만 쓴다.
 *
 * ## 바인딩 전 no-op이 안전한 근거
 * 바인딩 전 구간은 boot부터 `registerWebsocket`까지다. 이 구간에는 플레이어 세션이 하나도 없어
 * 재생·DoT 대상이 존재하지 않으므로, 이때의 tick을 버려도 잃는 pulse가 없다. 버려진 tick은 나중에
 * 바인딩된 처리기로 소급 전달하지 않는다.
 *
 * ## 2회 바인딩 금지 근거
 * 슬롯은 프로세스당 1회 만들고 1회 꽂는다. 두 번째 `bind`는 조립 경로가 중복됐다는 뜻이고, 조용히
 * 덮어쓰면 어느 처리기가 살아 있는지 알 수 없게 된다. 그래서 즉시 throw해 조립 오류를 드러내고 첫
 * 처리기를 유지한다.
 *
 * ## 참조 안정성
 * `slot`은 바인딩 전후로 같은 객체 참조다. 월드 시계는 `register` 시점에 슬롯 참조를 보관하므로,
 * 참조가 바뀌면 바인딩이 반영되지 않는다.
 */
export interface HealthPulseBinding {
  /** 월드 시계에 넘길 1Hz 슬롯. 바인딩 전 no-op, 바인딩 후 처리기에 tickSec을 그대로 위임한다. */
  readonly slot: WorldTickSlot
  /** 실 health-pulse 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: HealthPulseHandler): void
}

export function createHealthPulseBinding(): HealthPulseBinding {
  let bound: HealthPulseHandler | null = null

  const slot: WorldTickSlot = {
    name: 'healthPulse',
    intervalSec: 1,
    run(tickSec: number): void {
      bound?.(tickSec)
    },
  }

  return {
    slot,
    bind(handler: HealthPulseHandler): void {
      if (bound !== null) {
        throw new Error('조립 오류: health-pulse 핸들러가 이미 바인딩됐다(bind는 1회만 허용)')
      }
      bound = handler
    },
  }
}
