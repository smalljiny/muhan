import { createTickSlotBinding } from './lateBinding.js'
import type { WorldTickSlot } from './worldClock.js'

/** 잠력격발 만료 처리기. 월드 시계의 tickSec을 그대로 받는다(처리기는 자기 시계 `now`를 쓴다). */
export type UpDmgExpiryHandler = (tickSec: number) => void

/**
 * 잠력격발 만료 지연 바인딩 슬롯(#249, 스펙 §3.5·D19) — 월드 시계가 부르는 1Hz 슬롯을 나중에 조립된 만료
 * 처리기(`ws/upDmgExpiryWiring.ts`)로 위임한다. 처리기는 `ws/upDmgWiring.ts`가 꽂는다. 공통 계약(1회
 * 바인딩·참조 안정성 등)은 `lateBinding.ts`에 있다.
 *
 * ## 왜 전용 슬롯인가
 * health-pulse 슬롯은 `worldRuntime.slots`(creatureTick) **뒤**에 등록돼 있다. 만료 처리기를 거기 붙이면
 * `now = until + 1` 틱의 몬스터 자동 반격이 재조립 전 전투상태(낡은 PUPDMG)를 읽는다. 그래서 별도 슬롯을 만들어
 * boot가 creatureTick **앞**에 등록한다(`registerWorldSlots.ts`). 이 파일은 등록 순서를 정하지 않는다.
 *
 * 바인딩 전에는 플레이어 세션이 없어 정리할 대상이 없다.
 */
export interface UpDmgExpiryBinding {
  /** 월드 시계에 넘길 1Hz 슬롯. 바인딩 전 no-op, 바인딩 후 처리기에 tickSec을 그대로 위임한다. */
  readonly slot: WorldTickSlot
  /** 실 만료 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: UpDmgExpiryHandler): void
}

export function createUpDmgExpiryBinding(): UpDmgExpiryBinding {
  return createTickSlotBinding('upDmgExpiry', '잠력격발 만료')
}
