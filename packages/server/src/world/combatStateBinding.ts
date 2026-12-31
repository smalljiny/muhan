import { createTickSlotBinding } from './lateBinding.js'
import type { WorldTickSlot } from './worldClock.js'

/** 라이브 플레이어 전원의 싸움 상태 검사(`ws/combatStateNotifier.ts`의 `syncAll`). */
export type CombatStateHandler = (tickSec: number) => void

/**
 * 싸움 상태 지연 바인딩 슬롯(combat-state-notice 스펙 §3.3) — 월드 시계가 부르는 1Hz 슬롯을 나중에 조립된
 * 통지기로 위임한다. 처리기는 `ws/liveWorldWiring.ts`가 꽂는다. 공통 계약(1회 바인딩·참조 안정성 등)은
 * `lateBinding.ts`에 있다.
 *
 * boot는 이 슬롯을 맨 뒤에 등록한다(`registerWorldSlots.ts`). 같은 틱의 앞 슬롯이 바꾼 적 목록과 방을 본다.
 *
 * 바인딩 전에는 플레이어 세션이 없어 알릴 대상이 없다.
 */
export interface CombatStateBinding {
  /** 월드 시계에 넘길 1Hz 슬롯. 바인딩 전 no-op, 바인딩 후 처리기에 tickSec을 그대로 위임한다. */
  readonly slot: WorldTickSlot
  /** 실 검사 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: CombatStateHandler): void
}

export function createCombatStateBinding(): CombatStateBinding {
  return createTickSlotBinding('combatState', '싸움 상태')
}
