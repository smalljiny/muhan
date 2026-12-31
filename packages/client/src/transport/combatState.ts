// 본인의 싸움 상태 전이 — 순수 함수 모듈. 전송 계층 클래스를 import하지 않는다(knownSpellsState.ts 관례).
// 서버는 게임에 들어가거나 이어질 때와 값이 바뀌었을 때 전체를 보낸다.

import type { ServerEvent, ServerEventPayload } from 'shared/protocol'

/** 본인의 싸움 상태 — combat:state에서 종류를 뺀 계약 파생 타입이다. */
export type CombatState = Readonly<
  Pick<ServerEventPayload<'combat:state'>, 'fighting' | 'opponentIds'>
>

function isSame(a: CombatState, b: CombatState): boolean {
  return (
    a.fighting === b.fighting &&
    a.opponentIds.length === b.opponentIds.length &&
    a.opponentIds.every((id, index) => id === b.opponentIds[index])
  )
}

/**
 * 이벤트를 받은 뒤의 싸움 상태. 모르면 null이다. 값이 같으면 앞의 객체를 그대로 돌려준다. session:entered와, 직전
 * 캐릭터(characterId)가 아닌 캐릭터의 session:resumed는 남의 상태를 남기지 않게 null로 비운다.
 */
export function nextCombatState(
  combat: CombatState | null,
  event: ServerEvent,
  characterId: string | null = null,
): CombatState | null {
  switch (event.type) {
    case 'combat:state': {
      const next = { fighting: event.fighting, opponentIds: event.opponentIds }
      return combat !== null && isSame(combat, next) ? combat : next
    }
    case 'session:entered':
      return null
    case 'session:resumed':
      return event.characterId === characterId ? combat : null
    default:
      return combat
  }
}
