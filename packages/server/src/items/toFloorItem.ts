import type { ItemInstance } from 'shared'
import { copyProperties, type ContainedLike } from './toOwnedObject.js'

/**
 * 소유 문서(또는 내장 내용물) → 바닥 아이템 변환 — 버리기·바닥 컨테이너에 넣기(스펙 §3.3, D6).
 *
 * 소유 필드(`_id`·`owner`·`slot`·`equipped`·`schemaVersion`·`objnum`)는 `copyProperties`가 골라
 * 옮기지 않으므로 버려진다. 플래그는 바꾸지 않는다(오라클 `drop`은 플래그를 건드리지 않는다).
 * 순수 함수다 — 입력을 변형하지 않고 `keys`·`contains`도 새 배열로 만든다.
 */

/** 소유 문서에서 나온 바닥 아이템의 최상위 instanceId — `drop:<_id>`(D6). */
export function floorInstanceIdOf(objectId: string): string {
  return `drop:${objectId}`
}

/**
 * 내용물 재귀 변환 — instanceId는 `<최상위>:<경로>`이고 경로는 `world/itemInstance.ts`
 * `toItemInstance`의 점 경로 관례(`0`, `0.1`)를 따른다.
 */
function toFloorChild(item: ContainedLike, rootId: string, path: string): ItemInstance {
  return {
    instanceId: `${rootId}:${path}`,
    ...copyProperties(item),
    contains: item.contains.map((child, i) => toFloorChild(child, rootId, `${path}.${i}`)),
  }
}

/**
 * @param source 소유 문서 또는 내장 내용물(입력 불변).
 * @param instanceId 최상위 바닥 instanceId(보통 `floorInstanceIdOf(_id)`).
 */
export function toFloorItem(source: ContainedLike, instanceId: string): ItemInstance {
  return {
    instanceId,
    ...copyProperties(source),
    contains: source.contains.map((child, i) => toFloorChild(child, instanceId, String(i))),
  }
}
