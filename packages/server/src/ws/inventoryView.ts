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
