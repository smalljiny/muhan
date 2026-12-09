import type { WorldTickSlot } from './worldClock.js'

/** 잠력격발 만료 처리기. 월드 시계의 tickSec을 그대로 받는다(처리기는 자기 시계 `now`를 쓴다). */
export type UpDmgExpiryHandler = (tickSec: number) => void

/**
 * 잠력격발 만료 지연 바인딩 슬롯(#249, 스펙 §3.5·D19) — world 레이어가 ws·combat 레이어를 import하지 않고도
 * 나중에 조립된 만료 처리기(`ws/upDmgExpiryWiring.ts`)로 1Hz 월드 tick 슬롯을 위임하게 한다.
 * 구조와 계약은 `healthPulseBinding.ts`와 같다.
 *
 * ## 왜 전용 슬롯인가
 * health-pulse 슬롯은 `worldRuntime.slots`(creatureTick) **뒤**에 등록돼 있다. 만료 처리기를 거기 붙이면
 * `now = until + 1` 틱의 몬스터 자동 반격이 재조립 전 전투상태(낡은 PUPDMG)를 읽는다. 그래서 별도 슬롯을 만들어
 * boot가 creatureTick **앞**에 등록한다(`index.ts`). 이 파일은 등록 순서를 정하지 않는다.
 *
 * ## 왜 지연 바인딩인가
 * 처리기는 전송 함수가 갖춰지는 `registerWebsocket` 조립 단계에서야 만들 수 있다. 슬롯을 먼저 월드 시계에 넘기고,
 * 처리기가 준비되면 `bind`로 꽂는다.
 *
 * ## 바인딩 전 no-op이 안전한 근거
 * 바인딩 전 구간(boot ~ `registerWebsocket`)에는 플레이어 세션이 없어 정리할 대상이 없다. 버려진 tick은 소급
 * 전달하지 않는다.
 *
 * ## 2회 바인딩 금지·참조 안정성
 * 두 번째 `bind`는 조립 경로 중복이므로 throw하고 첫 처리기를 유지한다. `slot`은 바인딩 전후로 같은 참조다 —
 * 월드 시계는 `register` 시점의 슬롯 참조를 보관한다.
 */
export interface UpDmgExpiryBinding {
  /** 월드 시계에 넘길 1Hz 슬롯. 바인딩 전 no-op, 바인딩 후 처리기에 tickSec을 그대로 위임한다. */
  readonly slot: WorldTickSlot
  /** 실 만료 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: UpDmgExpiryHandler): void
}

export function createUpDmgExpiryBinding(): UpDmgExpiryBinding {
  let bound: UpDmgExpiryHandler | null = null

  const slot: WorldTickSlot = {
    name: 'upDmgExpiry',
    intervalSec: 1,
    run(tickSec: number): void {
      bound?.(tickSec)
    },
  }

  return {
    slot,
    bind(handler: UpDmgExpiryHandler): void {
      if (bound !== null) {
        throw new Error('조립 오류: 잠력격발 만료 핸들러가 이미 바인딩됐다(bind는 1회만 허용)')
      }
      bound = handler
    },
  }
}
