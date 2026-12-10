import { F_ISSET, PDINVI, PHIDDN, PINVIS } from './hexFlags.js'

/**
 * 점유자 가시성 판정 — 관찰자 기준으로 방의 다른 플레이어가 보이는지 정하는 순수 함수(스펙 §3.9, D12).
 *
 * 오라클 `room.c:637` 방 점유자 목록은 은신(PHIDDN)과, 관찰자가 투명체 감지(PDINVI)를 갖지 않을 때의
 * 투명(PINVIS)을 뺀다. `creature.c:44-46` `find_crt`는 PHIDDN을 보지 않고 투명만 거른다. 그래서 판정을
 * 둘로 나눈다.
 * - `isHiddenFrom`(은신 포함)은 목록 — 방 점유자 투영·`world:presence` — 에만 쓴다.
 * - `isInvisibleTo`(투명만)는 플레이어 지목 리졸버·관찰자 이벤트·대상 통지에 쓴다.
 *
 * 본인은 항상 보인다. DM 투명(PDMINV)은 켜는 명령이 없어 넣지 않는다(#129 몫).
 * 인자는 `composeCharacterFlags`가 합성한 P-flag hex다 — wiring의 `resolveActorFlags`가 만든다.
 */

/** characterId → 지금 시각의 합성 P-flag hex. 미등록이면 빈 hex다. wiring이 1회 만들어 모든 생산자가 공유한다. */
export type ResolveActorFlags = (characterId: string) => string

/** 관찰자가 투명체 감지(PDINVI) 중이면 true — 투명 점유자·MINVIS 몬스터·OINVIS 아이템·XINVIS 출구가 보인다. */
export function detectsInvisible(observerFlags: string): boolean {
  return F_ISSET(observerFlags, PDINVI)
}

/** 점유자가 투명(PINVIS)이고 관찰자가 감지(PDINVI)하지 못하면 true. 본인은 false. 은신(PHIDDN)은 보지 않는다. */
export function isInvisibleTo(
  occupantFlags: string,
  observerFlags: string,
  occupantId: string,
  observerId: string,
): boolean {
  return (
    occupantId !== observerId && F_ISSET(occupantFlags, PINVIS) && !detectsInvisible(observerFlags)
  )
}

/** 점유자가 은신(PHIDDN) 중이거나 관찰자에게 투명하면 true. 본인은 false. 목록 판정 전용이다. */
export function isHiddenFrom(
  occupantFlags: string,
  observerFlags: string,
  occupantId: string,
  observerId: string,
): boolean {
  return (
    occupantId !== observerId &&
    (F_ISSET(occupantFlags, PHIDDN) ||
      isInvisibleTo(occupantFlags, observerFlags, occupantId, observerId))
  )
}
