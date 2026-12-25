import type { InventoryItemView, ServerEvent } from 'shared'

/**
 * 클라이언트 본인 인벤 테스트 픽스처 — 소지품 항목과 인벤 상태를 바꾸는 와이어 이벤트 3종을 한 곳에서 만든다.
 *
 * `statsFixtures.testutil.ts`와 같은 방향이다: 상태·컴포넌트 테스트는 `InventoryItemView`를 쓰고,
 * 전송 계층 테스트는 소켓으로 흘려보낼 이벤트가 필요하다. 이벤트를 항목에서 파생시켜 입력과 기대값이
 * 갈라지지 않게 한다.
 */

/** 착용하지 않은 기본 항목. `overrides`로 필요한 필드만 갈아 끼운다. */
export function makeItemView(overrides: Partial<InventoryItemView> = {}): InventoryItemView {
  return {
    id: 'item-1',
    name: '단검',
    equipped: false,
    slot: null,
    ...overrides,
  }
}

/** 소지품 배열을 와이어 `inventory:snapshot` 이벤트로 감싼다. */
export function inventorySnapshotEvent(
  reason: Extract<ServerEvent, { type: 'inventory:snapshot' }>['reason'],
  items: readonly InventoryItemView[],
): Extract<ServerEvent, { type: 'inventory:snapshot' }> {
  return { type: 'inventory:snapshot', reason, items: [...items] }
}

/** 항목 하나와 삽입 위치를 와이어 `inventory:added` 이벤트로 감싼다. */
export function inventoryAddedEvent(
  item: InventoryItemView,
  index: number,
): Extract<ServerEvent, { type: 'inventory:added' }> {
  return { type: 'inventory:added', item, index }
}

/** 학습으로 `consumedObjectId` 항목을 소비한 `progress:studied` 이벤트. 나머지 필수 필드는 고정값이다. */
export function studiedEvent(
  consumedObjectId: string,
): Extract<ServerEvent, { type: 'progress:studied' }> {
  return {
    type: 'progress:studied',
    spellNo: 3,
    spellName: '화염',
    spells: Array.from({ length: 16 }, () => 0),
    consumedObjectId,
  }
}
