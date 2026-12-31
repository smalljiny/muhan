import { createTickSlotBinding } from './lateBinding.js'
import type { WorldTickSlot } from './worldClock.js'

/** 접속 시간 누적 처리기. 월드 시계의 tickSec을 받지만 경과는 벽시계로 잰다(`ws/playTimeWiring.ts`). */
export type PlayTimeHandler = (tickSec: number) => void

/**
 * 누적 접속 시간 지연 바인딩 슬롯(vote-booth-ballot 스펙 §3.2.4) — 월드 시계가 부르는 1Hz 슬롯을 나중에
 * 조립된 누적 처리기로 위임한다. 처리기는 `ws/liveWorldWiring.ts`가 꽂는다. 공통 계약(1회 바인딩·참조
 * 안정성 등)은 `lateBinding.ts`에 있다.
 *
 * boot는 이 슬롯을 health-pulse 뒤에 등록한다(`registerWorldSlots.ts`).
 *
 * 바인딩 전에는 플레이어 세션이 없어 누적할 대상이 없다.
 */
export interface PlayTimeBinding {
  /** 월드 시계에 넘길 1Hz 슬롯. 바인딩 전 no-op, 바인딩 후 처리기에 tickSec을 그대로 위임한다. */
  readonly slot: WorldTickSlot
  /** 실 누적 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: PlayTimeHandler): void
}

export function createPlayTimeBinding(): PlayTimeBinding {
  return createTickSlotBinding('playTime', '접속 시간 누적')
}
