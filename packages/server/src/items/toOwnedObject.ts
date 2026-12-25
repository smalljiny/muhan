import {
  objectSchema,
  type ContainedObject,
  type ItemInstance,
  type ObjectProperties,
  type OwnedObject,
} from 'shared'
import type { ZodError } from 'zod'
import { pickupTransition, type FlagTransition } from './flagTransitions.js'

/**
 * 바닥 아이템 → 소유 문서(v2) 변환 — 줍기 성공 처리(스펙 §3.4, 오라클 command2.c `get`).
 *
 * 핸들러는 이 결과를 확인한 뒤에만 방·인벤·저장 상태를 바꾼다. 그래서 throw하지 않고 결과 타입을
 * 돌려주며, 최상위 게이트를 통과해도 내용물이 저장 스키마 범위 밖(`type > 14` 등)이면 `ok: false`다.
 *
 * 순수 함수다 — 입력 아이템을 변형하지 않고 새 문서를 만든다(`keys`·`contains`도 새 배열).
 */

export type ToOwnedObjectResult =
  | { readonly ok: true; readonly doc: OwnedObject }
  | { readonly ok: false; readonly error: ZodError }

/**
 * 속성만 골라 복사한다 — `instanceId` 같은 런타임 필드가 문서에 새지 않게 필드를 하나씩 옮긴다.
 * `keys`는 참조를 분리한다.
 */
export function copyProperties(item: ObjectProperties): ObjectProperties {
  return {
    name: item.name,
    description: item.description,
    keys: [...item.keys],
    type: item.type,
    value: item.value,
    weight: item.weight,
    adjustment: item.adjustment,
    shotsmax: item.shotsmax,
    shotscur: item.shotscur,
    ndice: item.ndice,
    sdice: item.sdice,
    pdice: item.pdice,
    armor: item.armor,
    wearflag: item.wearflag,
    magicpower: item.magicpower,
    magicrealm: item.magicrealm,
    special: item.special,
    questnum: item.questnum,
    flags: item.flags,
    use_output: item.use_output,
  }
}

/** 내용물 재귀 입력 — 바닥 아이템(`ItemInstance`)과 내장 내용물(`ContainedObject`) 모두 맞는다. */
export type ContainedLike = ObjectProperties & { readonly contains: readonly ContainedLike[] }

/**
 * 내용물 재귀 변환 — 플래그는 바꾸지 않는다(오라클은 최상위에만 전이를 적용한다).
 * `instanceId`·소유 필드는 `copyProperties`가 골라 옮기지 않으므로 새지 않는다.
 */
export function toContained(item: ContainedLike): ContainedObject {
  return { ...copyProperties(item), contains: item.contains.map(toContained) }
}

/**
 * @param item 방 바닥에서 주운 아이템(입력 불변).
 * @param characterId 새 소유자 캐릭터 `_id`.
 * @param id 새 문서 `_id`(보통 새 Mongo ObjectId 16진 문자열).
 * @param transition 최상위 플래그 전이 정책(기본: 줍기). 바닥 컨테이너에서 꺼낼 때는 꺼내기 전이를 넘긴다.
 */
export function toOwnedObject(
  item: ItemInstance,
  characterId: string,
  id: string,
  transition: FlagTransition = pickupTransition,
): ToOwnedObjectResult {
  return parseOwned(item, characterId, id, transition)
}

/**
 * 속성·내용물 → 소유 문서 후보를 만들어 objectSchema로 재귀 검증한다(throw 없음).
 * `toOwnedObject`(바닥 아이템)와 `toOwnedFromContained`(내장 내용물)가 함께 쓴다.
 */
export function parseOwned(
  item: ContainedLike,
  characterId: string,
  id: string,
  transition: FlagTransition,
): ToOwnedObjectResult {
  const candidate = {
    ...copyProperties(item),
    flags: transition(item.flags),
    _id: id,
    owner: { type: 'character', id: characterId },
    slot: null,
    equipped: false,
    schemaVersion: 2,
    contains: item.contains.map(toContained),
  }
  // 재귀 검증 — 내용물의 type·flags 형식 위반도 여기서 걸러진다.
  const parsed = objectSchema.safeParse(candidate)
  return parsed.success ? { ok: true, doc: parsed.data } : { ok: false, error: parsed.error }
}
