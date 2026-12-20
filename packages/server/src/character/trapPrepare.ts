import type { Character, RoomNode } from 'shared'
import { clearsPrepareOnArrival, type TrapPrepareValue } from '../world/trapPrepare.js'

/**
 * character/trapPrepare — 캐릭터 문서 `trapPrepare`(경계, 원본 PPREPA·LT_PREPA)의 불변 갱신 헬퍼.
 *
 * 판정 규칙은 `world/trapPrepare.ts`가 맡고, 이 모듈은 문서를 바꾸지 않고 새 문서를 만드는 일만 한다.
 * 끄기는 키 삭제가 아니라 `active: false` 대입이다 — `$set`만 쓰는 flush가 꺼짐을 저장할 수 있게(hidden D3 선례).
 */

/** 경계 중인지 — 키 부재·null·`active: false`는 거짓. */
export function isPrepareActive(character: Character): boolean {
  return character.trapPrepare?.active === true
}

/** `trapPrepare`만 `value`로 바꾼 새 문서를 돌려준다. */
export function setTrapPrepare(character: Character, value: TrapPrepareValue): Character {
  return { ...character, trapPrepare: value }
}

/**
 * 이동·도망 도착 방의 함정 번호로 경계를 끈다(D8). 경계 중이고 방 함정이 0·1~7이면 `active`만 끈 새 문서를,
 * 그 밖에는 **같은 참조**를 돌려준다 — 호출자가 참조 비교로 저장 등록 여부를 정한다.
 * `room.trap`이 없으면(리터럴 픽스처) 0으로 본다.
 */
export function clearPrepareOnArrival(
  character: Character,
  room: Pick<RoomNode, 'trap'>,
): Character {
  const { trapPrepare } = character
  if (!trapPrepare?.active || !clearsPrepareOnArrival(room.trap ?? 0)) return character
  return { ...character, trapPrepare: { ...trapPrepare, active: false } }
}
