import type { WorldTickSlot } from './worldClock.js'

/** 접속 시간 누적 처리기. 월드 시계의 tickSec을 받지만 경과는 벽시계로 잰다(`ws/playTimeWiring.ts`). */
export type PlayTimeHandler = (tickSec: number) => void

/**
 * 누적 접속 시간 지연 바인딩 슬롯(vote-booth-ballot 스펙 §3.2.4) — world 레이어가 ws 레이어를 import하지 않고도
 * 나중에 조립된 누적 처리기로 1Hz 월드 tick 슬롯을 위임하게 한다. 구조와 계약은 `upDmgExpiryBinding.ts`와 같다.
 *
 * - 바인딩 전 no-op: boot ~ `registerWebsocket` 구간에는 플레이어 세션이 없어 누적할 대상이 없다. 버려진 tick은
 *   소급 전달하지 않는다.
 * - 2회 바인딩 금지: 두 번째 `bind`는 조립 경로 중복이므로 throw하고 첫 처리기를 유지한다.
 * - 참조 안정: `slot`은 바인딩 전후로 같은 참조다(월드 시계가 `register` 시점의 참조를 보관한다).
 */
export interface PlayTimeBinding {
  /** 월드 시계에 넘길 1Hz 슬롯. 바인딩 전 no-op, 바인딩 후 처리기에 tickSec을 그대로 위임한다. */
  readonly slot: WorldTickSlot
  /** 실 누적 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: PlayTimeHandler): void
}

export function createPlayTimeBinding(): PlayTimeBinding {
  let bound: PlayTimeHandler | null = null

  const slot: WorldTickSlot = {
    name: 'playTime',
    intervalSec: 1,
    run(tickSec: number): void {
      bound?.(tickSec)
    },
  }

  return {
    slot,
    bind(handler: PlayTimeHandler): void {
      if (bound !== null) {
        throw new Error('조립 오류: 접속 시간 누적 핸들러가 이미 바인딩됐다(bind는 1회만 허용)')
      }
      bound = handler
    },
  }
}
