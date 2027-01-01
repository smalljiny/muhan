import type { InventoryItemView, ItemEquipVerb, ItemUseVerb, ObjectInstance } from 'shared'
import { HELD, POTION, SCROLL, WAND, WIELD } from '../items/taxonomy.js'
import { isNeverHoldable, isWearableFlag } from '../items/wear.js'

/**
 * 종류 → 사용 동사(v29, #205 T12.2) — 물약 마셔(drink)·두루마리 읽어(readscroll)·막대 zap. 사용(use)이 같은 종류를
 * 같은 명령에 넘긴다(command9.c:532-543). 표에 없는 종류는 동사가 없어 뷰에서 필드를 생략한다.
 */
const USE_VERB_BY_TYPE: ReadonlyMap<number, ItemUseVerb> = new Map([
  [POTION, 'drink'],
  [SCROLL, 'read'],
  [WAND, 'zap'],
])

/**
 * 착용 동사(v97, #559) — 그 물건을 착용하는 명령의 종류. 없으면 `undefined`다. 위에서부터 본다.
 * - 입는 부위(`isWearableFlag`)는 wear(입어), WIELD는 wield(무장).
 * - HELD는 hold(쥐어). 단 사용 동사가 있거나 누가 쥐어도 거부되는 물건(`isNeverHoldable`)은 뺀다.
 * - wearflag 0과 범위 밖은 없다.
 *
 * 직업·레벨·이미 찬 칸처럼 사람이나 때에 따라 다른 거부는 보지 않는다 — 명령을 보냈을 때 서버가 문구로 알린다.
 */
function equipVerbOf(
  doc: ObjectInstance,
  useVerb: ItemUseVerb | undefined,
): ItemEquipVerb | undefined {
  if (isWearableFlag(doc.wearflag)) return 'wear'
  if (doc.wearflag === WIELD) return 'wield'
  if (doc.wearflag === HELD && useVerb === undefined && !isNeverHoldable(doc)) return 'hold'
  return undefined
}

/**
 * 소유 문서 → 소지품 뷰 투영(spec §3.5) — `inventory:added`(줍기)와 `inventory:snapshot`(진입·조회)이
 * 같은 투영을 쓰도록 둔 단일 출처다.
 *
 * 사용 동사(useVerb)는 물약·두루마리·막대만 싣고 그 밖의 종류는 생략한다(v29). 착용 동사(equipVerb)는 `equipVerbOf`가
 * 정하고, 착용한 물건에도 같은 규칙으로 싣는다(v97). 동사가 없으면 키 자체를 넣지 않는다.
 *
 * 필드를 하나씩 골라 옮긴다 — 문서를 펼치면 `adjustment`(PDMAGI 관찰자 전용 정보, D8) 같은 속성이
 * 상태 이벤트에 샌다. 순수 함수다.
 */
export function toInventoryItemView(doc: ObjectInstance): InventoryItemView {
  const useVerb = USE_VERB_BY_TYPE.get(doc.type)
  const equipVerb = equipVerbOf(doc, useVerb)
  return {
    id: doc._id,
    name: doc.name,
    equipped: doc.equipped,
    slot: doc.slot,
    ...(useVerb === undefined ? {} : { useVerb }),
    ...(equipVerb === undefined ? {} : { equipVerb }),
  }
}

/**
 * 라이브 인벤 전체 → `inventory:snapshot.items` 투영(spec §3.5) — 진입 스냅샷과 `inventory:list`가 같이 쓴다.
 *
 * 착용품을 포함한 전체를 싣고(착용 #201·패널 #61이 같은 이벤트를 쓴다), OINVIS를 거르지 않으며(D14 —
 * 관찰자 플래그로 거르면 PDINVI가 바뀔 때마다 재전송이 필요하다), 입력 순서(인벤 `compareInventoryOrder` 순서)를 그대로 둔다.
 * 순수 함수다.
 */
export function toInventoryItemViews(inventory: readonly ObjectInstance[]): InventoryItemView[] {
  return inventory.map(toInventoryItemView)
}
