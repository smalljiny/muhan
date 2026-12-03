import {
  objectSchema,
  type ContainedObject,
  type ItemInstance,
  type ObjectProperties,
  type OwnedObject,
} from 'shared'
import type { ZodError } from 'zod'
import { F_CLR, F_ISSET, F_SET, OHIDDN, OPERM2, OPERMT, OTEMPP } from '../world/hexFlags.js'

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
 * 최상위 플래그 전이 — 오라클 `get` 성공 처리 순서 그대로.
 *
 * 1. OTEMPP면 OPERM2·OTEMPP 해제
 * 2. OPERMT면 OPERM2 설정, OPERMT 해제(`get_perm_obj`의 플래그 부분)
 * 3. OHIDDN 해제
 */
function transitionFlags(flags: string): string {
  const afterTemp = F_ISSET(flags, OTEMPP) ? F_CLR(F_CLR(flags, OPERM2), OTEMPP) : flags
  const afterPerm = F_ISSET(afterTemp, OPERMT) ? F_CLR(F_SET(afterTemp, OPERM2), OPERMT) : afterTemp
  return F_CLR(afterPerm, OHIDDN)
}

/**
 * 속성만 골라 복사한다 — `instanceId` 같은 런타임 필드가 문서에 새지 않게 필드를 하나씩 옮긴다.
 * `keys`는 참조를 분리한다.
 */
function copyProperties(item: ObjectProperties): ObjectProperties {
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
  }
}

/** 내용물 재귀 변환 — 플래그는 바꾸지 않는다(오라클은 최상위에만 전이를 적용한다). */
function toContained(item: ItemInstance): ContainedObject {
  return { ...copyProperties(item), contains: item.contains.map(toContained) }
}

/**
 * @param item 방 바닥에서 주운 아이템(입력 불변).
 * @param characterId 새 소유자 캐릭터 `_id`.
 * @param id 새 문서 `_id`(보통 새 Mongo ObjectId 16진 문자열).
 */
export function toOwnedObject(
  item: ItemInstance,
  characterId: string,
  id: string,
): ToOwnedObjectResult {
  const candidate = {
    ...copyProperties(item),
    flags: transitionFlags(item.flags),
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
