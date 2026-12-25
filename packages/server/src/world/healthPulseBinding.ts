import { createTickSlotBinding } from './lateBinding.js'
import type { WorldTickSlot } from './worldClock.js'

/** health-pulse 처리기. 월드 시계의 tickSec을 그대로 받는다. */
export type HealthPulseHandler = (tickSec: number) => void

/**
 * health-pulse 지연 바인딩 슬롯 — 월드 시계가 부르는 1Hz 슬롯을 나중에 조립된 플레이어 health-pulse
 * 처리기(`ws/healthPulseWiring.ts`)로 위임한다. 처리기는 `ws/tickHandlerWiring.ts`가 꽂는다. 공통
 * 계약(1회 바인딩·참조 안정성 등)은 `lateBinding.ts`에 있다.
 *
 * boot는 이 슬롯을 creatureTick **뒤**에 등록한다(`registerWorldSlots.ts`).
 *
 * 바인딩 전에는 플레이어 세션이 없어 재생·DoT 대상이 없다. 이때의 tick을 버려도 잃는 pulse가 없다.
 */
export interface HealthPulseBinding {
  /** 월드 시계에 넘길 1Hz 슬롯. 바인딩 전 no-op, 바인딩 후 처리기에 tickSec을 그대로 위임한다. */
  readonly slot: WorldTickSlot
  /** 실 health-pulse 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: HealthPulseHandler): void
}

export function createHealthPulseBinding(): HealthPulseBinding {
  return createTickSlotBinding('healthPulse', 'health-pulse')
}
