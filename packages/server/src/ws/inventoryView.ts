import type { InventoryItemView, ItemUseVerb, ObjectInstance } from 'shared'
import { POTION, SCROLL, WAND } from '../items/taxonomy.js'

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
 * 소유 문서 → 소지품 뷰 투영(spec §3.5) — `inventory:added`(줍기)와 `inventory:snapshot`(진입·조회)이
 * 같은 투영을 쓰도록 둔 단일 출처다.
 *
 * 사용 동사(useVerb)는 물약·두루마리·막대만 싣고 그 밖의 종류는 생략한다(v29).
 *
 * 필드를 하나씩 골라 옮긴다 — 문서를 펼치면 `adjustment`(PDMAGI 관찰자 전용 정보, D8) 같은 속성이
 * 상태 이벤트에 샌다. 순수 함수다.
 */
export function toInventoryItemView(doc: ObjectInstance): InventoryItemView {
  const view = { id: doc._id, name: doc.name, equipped: doc.equipped, slot: doc.slot }
  const useVerb = USE_VERB_BY_TYPE.get(doc.type)
  return useVerb === undefined ? view : { ...view, useVerb }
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
