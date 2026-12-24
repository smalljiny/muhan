import type { OspellEntry, ServerEvent } from 'shared'

/** 실행할 공격 주문 — 주문번호·격자 행·표시 이름. */
export interface OffensiveSpellRef {
  readonly spellNo: number
  readonly osp: OspellEntry
  readonly spellName: string
}

export interface OffensiveExecutionResult {
  /**
   * 효과 성공(원본 반환 `n`: hit·self). 되쓰기(라이브 재조회) 실패도 false다 — 호출자는 소비·대기시간 기록을
   * 하지 않는다. 실행 결과(피해·처치)는 이미 적용된 부분 반영 상태다(attack 선례).
   */
  readonly succeeded: boolean
  readonly events: readonly ServerEvent[]
  /**
   * 사람 대상 처치의 지연 사망 통지(D11). 있으면 최외곽 핸들러가 `events`(아이템 경로는 소비 이벤트까지)를 먼저
   * push한 뒤 부르고 `undefined`를 반환한다. 사망 seam 예외는 근접 PvP(attackPlayer)와 같이 전파된다.
   */
  readonly afterResponse?: () => void
}
