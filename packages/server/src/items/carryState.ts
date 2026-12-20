import { weightOf, type CarrierState, type WeightNode } from 'shared'
import { buildStatContext } from '../combat/buildStatContext.js'
import { F_ISSET, OCONTN, OWTLES } from '../world/hexFlags.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'

/**
 * 소지 무게·개수 산출 — 오라클 `weight_ply`·`count_inv(-1)`·`weight_obj` 공식(스펙 §3.3).
 *
 * 재귀 무게 합은 shared `weightOf`(`weight_obj` 이식)를 그대로 쓴다 — 여기서 재구현하지 않는다.
 * 이 모듈은 아이템의 hex flags를 `WeightNode`로 옮기고(`toWeightNode`), 착용/미착용 합산 규칙을 적용한다.
 *
 * 순수 함수다 — 입력을 변형하지 않고 새 객체를 반환한다.
 */

/**
 * 무게 노드로 바꿀 수 있는 아이템의 최소 구조 — 바닥 `ItemInstance`, 소유 문서 `ObjectInstance`,
 * 내장 `ContainedObject`가 모두 구조적으로 만족한다.
 */
export interface WeighableObject {
  readonly weight: number
  readonly flags: string
  readonly contains: readonly WeighableObject[]
}

/**
 * 아이템 → `WeightNode`. OWTLES(bit 7)를 `weightless`로 옮기고 `contains`를 재귀 변환한다.
 *
 * `weightless`는 **부모가** 이 노드를 합산에서 뺄지 정하는 값이다. 최상위 노드의 `weightless`는
 * `weightOf`가 읽지 않으므로, 최상위 OWTLES는 `carryState`의 미착용 합산 제외 규칙에서만 쓰인다.
 */
export function toWeightNode(node: WeighableObject): WeightNode {
  return {
    weight: node.weight,
    weightless: F_ISSET(node.flags, OWTLES),
    contents: node.contains.map(toWeightNode),
  }
}

/**
 * 라이브 캐릭터의 소지 상태(줍기 전 값).
 *
 * - `weightCarried` = 미착용 비-OWTLES 아이템의 `weightOf` 합 + 착용 아이템 전부의 `weightOf` 합
 *   (`weight_ply`: 착용품은 OWTLES여도 센다).
 * - `invCount` = 착용 수 + 미착용 수 + 미착용 OCONTN 아이템의 `shotscur` 합(`count_inv(-1)`).
 *   오라클의 `MIN(200, …)` 상한(`COUNT_INV_CAP`)은 150 판정에 영향이 없어 적용하지 않는다.
 * - `context` = `buildStatContext(live, flags)` — 전투와 같은 힘·클래스·레벨.
 *
 * @param flags P-flag hex 스냅샷(`buildStatContext`의 PPROTE 판정·자기 강화 기술 가산용).
 */
export function carryState(live: LiveCharacter, flags: string): CarrierState {
  const { weightCarried, invCount } = live.inventory.reduce(
    (acc, item) => {
      if (item.equipped) {
        return {
          weightCarried: acc.weightCarried + weightOf(toWeightNode(item)),
          invCount: acc.invCount + 1,
        }
      }
      const weight = F_ISSET(item.flags, OWTLES) ? 0 : weightOf(toWeightNode(item))
      const contained = F_ISSET(item.flags, OCONTN) ? item.shotscur : 0
      return {
        weightCarried: acc.weightCarried + weight,
        invCount: acc.invCount + 1 + contained,
      }
    },
    { weightCarried: 0, invCount: 0 },
  )
  return { weightCarried, invCount, context: buildStatContext(live, flags) }
}

/** 오라클 `count_inv`의 개수 상한(files1.c:108 `MIN(200,total)`). */
const COUNT_INV_CAP = 200

/**
 * 사 전용 개수 — 착용 수 + `min(200, 미착용 수)`(스펙 D6, 오라클 `count_inv(ply, 0)`).
 *
 * 보따리 내용물(OCONTN의 shotscur)은 세지 않는다 — 줍기용 `carryState`(`count_inv(-1)`)와 다르다.
 * 순수 함수다 — 입력을 변형하지 않는다.
 */
export function buyInvCount(inventory: readonly { readonly equipped: boolean }[]): number {
  const worn = inventory.filter((item) => item.equipped).length
  return worn + Math.min(COUNT_INV_CAP, inventory.length - worn)
}

/**
 * 몬스터 구입 전용 개수 — `min(200, 미착용 수 + 미착용 OCONTN 아이템의 shotscur 합)`
 * (오라클 `count_inv(ply, -1)`, command10.c:564).
 *
 * 원본의 줍기·꺼내기(command2.c:714-716)는 착용 수를 따로 더하지만, 몬스터 구입은 `count_inv`만
 * 부르므로 착용품을 세지 않는다 — 줍기용 `carryState`의 `invCount`와 다르다.
 * 순수 함수다 — 입력을 변형하지 않는다.
 */
export function purchaseInvCount(
  inventory: readonly {
    readonly equipped: boolean
    readonly flags: string
    readonly shotscur: number
  }[],
): number {
  const total = inventory
    .filter((item) => !item.equipped)
    .reduce((sum, item) => sum + 1 + (F_ISSET(item.flags, OCONTN) ? item.shotscur : 0), 0)
  return Math.min(COUNT_INV_CAP, total)
}
