// 마지막으로 받은 물건 값의 상태 전이 — 순수 함수 모듈. 전송 계층 클래스를 import하지 않는다(optionsState.ts 관례).
// 로그는 줄 수에 상한이 있어 값을 로그에서 찾지 않는다.

import type { ServerEvent } from 'shared/protocol'

/** 마지막으로 받은 물건 값. kind가 pawn이면 팔 값, repair면 수리비다. */
export interface Appraisal {
  readonly objectId: string
  readonly kind: 'pawn' | 'repair'
  readonly amount: number
}

/**
 * 이벤트를 받은 뒤의 마지막 값. 모르면 null이다. session:entered와, 직전 캐릭터(characterId)가 아닌 캐릭터의
 * session:resumed는 남의 값을 남기지 않게 null로 비운다.
 */
export function nextAppraisal(
  appraisal: Appraisal | null,
  event: ServerEvent,
  characterId: string | null = null,
): Appraisal | null {
  switch (event.type) {
    case 'shop:result': {
      // 둘은 가치의 결과에만 있다. 스키마의 그 규칙은 타입에 나오지 않는다.
      const { objectId, valueKind: kind, amount } = event
      return objectId === undefined || kind === undefined ? appraisal : { objectId, kind, amount }
    }
    case 'session:entered':
      return null
    case 'session:resumed':
      return event.characterId === characterId ? appraisal : null
    default:
      return appraisal
  }
}
