// 본인이 배운 주문의 상태 전이 — 순수 함수 모듈. 전송 계층 클래스를 import하지 않는다(optionsState.ts 관례).
// 서버는 게임에 들어갈 때와 주문을 배웠을 때 목록 전체를 보낸다.

import type { ServerEvent, ServerEventPayload } from 'shared/protocol'

/** 배운 주문의 목록 — character:spells의 spells를 받은 차례 그대로 쓰는 계약 파생 타입이다. */
export type KnownSpells = Readonly<ServerEventPayload<'character:spells'>['spells']>

/**
 * 이벤트를 받은 뒤의 배운 주문. 모르면 null이고, 배운 주문이 없으면 빈 목록이다. session:entered와, 직전
 * 캐릭터(characterId)가 아닌 캐릭터의 session:resumed는 남의 목록을 남기지 않게 null로 비운다.
 */
export function nextKnownSpells(
  knownSpells: KnownSpells | null,
  event: ServerEvent,
  characterId: string | null = null,
): KnownSpells | null {
  switch (event.type) {
    case 'character:spells':
      return event.spells
    case 'session:entered':
      return null
    case 'session:resumed':
      return event.characterId === characterId ? knownSpells : null
    default:
      return knownSpells
  }
}
