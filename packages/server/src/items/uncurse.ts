import type { ObjectInstance } from 'shared'
import { F_CLR, OCURSE } from '../world/hexFlags.js'
import { isCursed } from './flags.js'

/** 저주 해제 결과 — 새 소지품과 그 안에서 바뀐 문서(소지품 순서, 저장 표시 대상). */
export interface UncurseResult {
  readonly inventory: readonly ObjectInstance[]
  readonly changed: readonly ObjectInstance[]
}

/**
 * 착용한 물건의 저주를 푼다 — 원본 `remove_curse`의 `ready[]` 순회(magic6.c:259-261·296-298).
 *
 * 착용품(`equipped`) 가운데 OCURSE인 문서만 그 비트를 끈 새 문서로 바꾼다. 들고만 있는 물건과 컨테이너 안은
 * 보지 않는다(D8). 바뀐 것이 없으면 입력 소지품을 같은 참조로 돌려준다.
 *
 * 순수 함수 — 입력을 변형하지 않는다.
 */
export function uncurseEquipped(inventory: readonly ObjectInstance[]): UncurseResult {
  const changed: ObjectInstance[] = []
  const next = inventory.map((doc) => {
    if (!doc.equipped || !isCursed(doc.flags)) return doc
    const uncursed = { ...doc, flags: F_CLR(doc.flags, OCURSE) }
    changed.push(uncursed)
    return uncursed
  })
  return { inventory: changed.length === 0 ? inventory : next, changed }
}
