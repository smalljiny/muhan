// 본인 인벤 상태 전이 — 순수 함수 모듈. 전송 계층 클래스를 import하지 않고 shared 계약 타입만 쓴다
// (클라이언트 모듈 사이에 순환을 만들지 않기 위함, combatLogFilter.ts 관례).
// 모든 전이는 새 배열을 돌려주고 입력 배열을 변형하지 않는다. 기존 원소 참조는 그대로 옮긴다.

import type { InventoryItemView, ServerEvent } from 'shared/protocol'

/**
 * 본인 소지품 상태 — `inventory:snapshot.items[]`와 같은 좌표계·순서의 읽기 전용 배열이다.
 * 원소 타입을 와이어 계약에서 파생해 계약이 바뀌면 사용처가 함께 타입 에러로 드러난다.
 */
export type InventoryState = readonly InventoryItemView[]

/**
 * `index` 위치에 `item`을 끼운 새 배열을 돌려준다. `index`가 길이보다 크면 끝에 붙인다(방어적 clamp).
 * 서버가 보낸 `inventory:added.index`는 삽입한 뒤 배열 위치라 같은 위치에 끼우면 서버 배열과 같아진다.
 */
export function insertAt(
  inventory: InventoryState,
  item: InventoryItemView,
  index: number,
): InventoryState {
  const at = Math.min(index, inventory.length)
  return [...inventory.slice(0, at), item, ...inventory.slice(at)]
}

/**
 * `id`가 같은 항목을 뺀 새 배열을 돌려준다. 일치 항목이 없으면 **같은 참조**를 돌려줘
 * 호출부가 참조 비교로 "변화 없음"을 판정해 통지를 생략할 수 있게 한다.
 */
export function removeById(inventory: InventoryState, id: string): InventoryState {
  const at = inventory.findIndex((item) => item.id === id)
  if (at === -1) return inventory
  return [...inventory.slice(0, at), ...inventory.slice(at + 1)]
}

/**
 * `item.id`와 같은 id의 항목을 같은 위치에서 `item`으로 바꾼 새 배열을 돌려준다(inventory:updated, 착용 상태 델타).
 * 일치 항목이 없거나 그 자리에 이미 같은 객체가 있으면 **같은 참조**를 돌려준다(removeById와 같은 "변화 없음" 계약).
 */
export function replaceById(inventory: InventoryState, item: InventoryItemView): InventoryState {
  const at = inventory.findIndex((current) => current.id === item.id)
  if (at === -1 || inventory[at] === item) return inventory
  return [...inventory.slice(0, at), item, ...inventory.slice(at + 1)]
}

type InventoryEvent = Extract<
  ServerEvent,
  {
    type:
      | 'inventory:snapshot'
      | 'inventory:added'
      | 'inventory:removed'
      | 'inventory:updated'
      | 'progress:studied'
  }
>

/**
 * 이벤트를 받은 뒤의 소지품. 스냅샷은 통째로 바꾸고 나머지는 델타다. 기준이 없으면(null) 델타를 무시한다 — 곧 올 진입
 * 스냅샷이 기준을 세운다. 바뀐 것이 없으면 **같은 참조**를 돌려준다.
 */
export function nextInventory(
  inventory: InventoryState | null,
  event: InventoryEvent,
): InventoryState | null {
  if (event.type === 'inventory:snapshot') return event.items
  if (inventory === null) return null
  switch (event.type) {
    case 'inventory:added':
      return insertAt(inventory, event.item, event.index)
    case 'progress:studied':
      return removeById(inventory, event.consumedObjectId)
    case 'inventory:removed':
      return event.ids.reduce(removeById, inventory)
    case 'inventory:updated':
      return event.items.reduce(replaceById, inventory)
  }
}
