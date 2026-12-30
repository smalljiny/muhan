// 본인 스탯의 상태 전이 — 순수 함수 모듈. 전송 계층 클래스를 import하지 않는다(knownSpellsState.ts 관례).

import type { ServerEvent, ServerEventPayload } from 'shared/protocol'

/**
 * 스탯 서브상태 — character:stats 페이로드(`ServerEventPayload`)를 그대로 쓰는 계약 파생 타입이다.
 * 와이어 계약이 바뀌면 패널 쪽 사용처가 함께 타입 에러로 드러난다.
 */
export type StatsState = ServerEventPayload<'character:stats'>

/**
 * 이벤트를 받은 뒤의 본인 스탯. 모르면 null이다. session:entered와, 직전 캐릭터(characterId)가 아닌 캐릭터의
 * session:resumed는 앞 캐릭터의 직업으로 버튼을 정하지 않게 null로 비운다.
 */
export function nextStats(
  stats: StatsState | null,
  event: ServerEvent,
  characterId: string | null,
): StatsState | null {
  switch (event.type) {
    case 'character:stats': {
      // 스냅샷이지 델타가 아니다 — 판별자만 떼고 스탯 전체를 통째로 교체한다.
      const { type: _type, ...next } = event
      return next
    }
    case 'session:entered':
      return null
    case 'session:resumed':
      return event.characterId === characterId ? stats : null
    default:
      return stats
  }
}
