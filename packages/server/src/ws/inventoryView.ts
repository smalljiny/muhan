import type { InventoryItemView, ObjectInstance } from 'shared'

/**
 * 소유 문서 → 소지품 뷰 투영(spec §3.5) — `inventory:added`(줍기)와 `inventory:snapshot`(진입·조회)이
 * 같은 투영을 쓰도록 둔 단일 출처다.
 *
 * 필드를 하나씩 골라 옮긴다 — 문서를 펼치면 `adjustment`(PDMAGI 관찰자 전용 정보, D8) 같은 속성이
 * 상태 이벤트에 샌다. 순수 함수다.
 */
export function toInventoryItemView(doc: ObjectInstance): InventoryItemView {
  return { id: doc._id, name: doc.name, equipped: doc.equipped, slot: doc.slot }
}

/**
 * 라이브 인벤 전체 → `inventory:snapshot.items` 투영(spec §3.5) — 진입 스냅샷과 `inventory:list`가 같이 쓴다.
 *
 * 착용품을 포함한 전체를 싣고(착용 #201·패널 #61이 같은 이벤트를 쓴다), OINVIS를 거르지 않으며(D14 —
 * 관찰자 플래그로 거르면 PDINVI가 바뀔 때마다 재전송이 필요하다), 입력 순서(인벤 `_id` 정렬)를 그대로 둔다.
 * 순수 함수다.
 */
export function toInventoryItemViews(inventory: readonly ObjectInstance[]): InventoryItemView[] {
  return inventory.map(toInventoryItemView)
}
