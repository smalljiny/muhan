import type { UpDmgExpiryHandler } from '../world/upDmgExpiryBinding.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { safeLogError } from './isolate.js'
import type { UpDmgExpire } from './upDmgExpiry.js'

/**
 * 잠력격발 만료 슬롯 처리기(#249, 스펙 §3.5 "처리 단계"·D19) — 전용 1Hz 지연 바인딩 슬롯
 * (`world/upDmgExpiryBinding.ts`)에 꽂혀 매 틱 라이브 플레이어를 순회하며 공유 만료 정리 루틴
 * (`ws/upDmgExpiry.ts`)을 부른다. 정리 대상 판정과 (a)–(f) 단계·실패 경계는 루틴이 소유한다.
 *
 * - **시각**: 호출당 `deps.now()`를 1회 읽어 모든 플레이어에 같은 값을 쓴다. 슬롯이 넘기는 `tickSec`은 쓰지
 *   않는다 — `upDmg.until`은 묶음 시계(`now`) 도메인이다(health-pulse 관례).
 * - **플레이어 단위 격리**: 루틴은 던지지 않는 계약이지만, 그래도 던지면 `{err, characterId}`를 남기고 다음
 *   플레이어로 넘어간다(health-pulse 7단계와 같음). 슬롯 전체 예외는 `WorldClock.onTick`이 다시 격리한다.
 * - **상태 없음**: 처리기는 메모리 상태를 갖지 않는다. 라이브 `until = null`이 "처리함" 표시를 겸한다(D7).
 *   재조립 연속 실패의 로그 억제 카운트는 루틴(`upDmgExpiry.ts`)이 소유하고, 재시도는 매 틱 그대로 일어난다.
 */

export interface UpDmgExpiryWiringDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'list'>
  readonly now: () => number
  /** 공유 만료 정리 루틴 — 잠력격발 명령 핸들러와 같은 인스턴스(`LiveWorldWiring.upDmgExpiry`). */
  readonly expire: UpDmgExpire
  readonly logger: EntryLogger
}

/** 만료 슬롯 처리기를 만든다. 반환 함수는 `UpDmgExpiryBinding.bind`에 꽂으며 던지지 않는다. */
export function createUpDmgExpiryHandler(deps: UpDmgExpiryWiringDeps): UpDmgExpiryHandler {
  const logError = safeLogError(deps.logger)
  return () => {
    let now: number
    let ids: string[]
    try {
      now = deps.now()
      ids = deps.liveRegistry.list().map((live) => live.character._id)
    } catch (err) {
      logError({ err }, 'upDmg 만료: 시각 읽기·라이브 순회 실패 — 이번 tick을 건너뛴다')
      return
    }
    for (const id of ids) {
      try {
        deps.expire(id, now)
      } catch (err) {
        logError({ err, characterId: id }, 'upDmg 만료 처리 실패 — 이 플레이어만 건너뛴다')
      }
    }
  }
}
