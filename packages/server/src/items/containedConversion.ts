import type { ContainedObject, OwnedObject } from 'shared'
import type { FlagTransition } from './flagTransitions.js'
import { parseOwned, toContained, type ToOwnedObjectResult } from './toOwnedObject.js'

/**
 * 소유 문서 ↔ 내장 내용물 변환 — 컨테이너에 넣기·소지/착용 컨테이너에서 꺼내기(스펙 §3.3 변환 표).
 *
 * 순수 함수이고 throw하지 않는다. 입력을 변형하지 않고 새 객체·배열을 만든다.
 */

/**
 * 소유 문서 → 내장 내용물. 소유 필드(`_id`·`owner`·`slot`·`equipped`·`schemaVersion`·`objnum`)를
 * 버리고 `contains`를 재귀 보존한다. 플래그는 바꾸지 않는다.
 */
export function toContainedObject(doc: OwnedObject): ContainedObject {
  return toContained(doc)
}

/**
 * 내장 내용물 → 소유 문서. 새 `_id`와 character 소유 필드를 붙이고 최상위에 꺼내기 전이를 쓴다.
 * 내용물이 저장 스키마 범위 밖(`type > 14` 등)이면 `ok: false`다.
 *
 * @param transition 단일 꺼내기는 `takeSingleTransition`, `모두` 꺼내기는 `takeAllTransition`(D7).
 */
export function toOwnedFromContained(
  contained: ContainedObject,
  characterId: string,
  id: string,
  transition: FlagTransition,
): ToOwnedObjectResult {
  return parseOwned(contained, characterId, id, transition)
}
