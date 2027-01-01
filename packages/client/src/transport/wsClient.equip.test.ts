// WsClient 착용 반영 — inventory:updated가 같은 id 항목을 제자리 교체하고, removeItem이 item:remove를 보낸다
// (스펙 §3.4 T-C4·T-C5). 입기·무장·쥐기는 equipItem이 보낸다(equip-buttons 스펙 §3.2).
// 송신 프레임 형태는 모두 dropItem(item:drop{objectId})과 같다.
import { describe, it, expect } from 'vitest'
import type { InventoryItemView, ServerEvent } from 'shared'
import { inventorySnapshotEvent, makeItemView } from '../test/inventoryFixtures.testutil.js'
import { connectedHarness, sentFrames } from '../test/wsHarness.testutil.js'

const SOCKET_CLOSED = 3

const A = makeItemView({ id: 'a', name: '단검' })
const B = makeItemView({ id: 'b', name: '갑옷' })
const C = makeItemView({ id: 'c', name: '투구', equipped: true, slot: 6 })
const B_WORN = makeItemView({ id: 'b', name: '갑옷', equipped: true, slot: 0 })
const C_OFF = makeItemView({ id: 'c', name: '투구' })

function updatedEvent(
  items: [InventoryItemView, ...InventoryItemView[]],
): Extract<ServerEvent, { type: 'inventory:updated' }> {
  return { type: 'inventory:updated', items }
}

function harnessWithInventory() {
  const h = connectedHarness()
  h.last().emit(inventorySnapshotEvent('entry', [A, B, C]))
  return h
}

describe('WsClient inventory:updated', () => {
  it('replaces every listed item in place with one notification', () => {
    const { client, last } = harnessWithInventory()
    let notified = 0
    client.subscribe(() => notified++)
    last().emit(updatedEvent([B_WORN, C_OFF]))
    expect(client.getSnapshot().inventory).toEqual([A, B_WORN, C_OFF])
    // 이벤트 기록 1회 + 인벤 상태 1회 — 항목마다 따로 통지하지 않는다.
    expect(notified).toBe(2)
  })

  it('ignores unknown ids and keeps the reference when nothing matches', () => {
    const { client, last } = harnessWithInventory()
    const before = client.getSnapshot().inventory
    let notified = 0
    client.subscribe(() => notified++)
    last().emit(
      updatedEvent([makeItemView({ id: 'missing', name: '반지', equipped: true, slot: 8 })]),
    )
    expect(client.getSnapshot().inventory).toBe(before)
    expect(notified).toBe(1)
  })

  it('applies known ids and skips unknown ones in the same event', () => {
    const { client, last } = harnessWithInventory()
    last().emit(updatedEvent([makeItemView({ id: 'missing' }), B_WORN]))
    expect(client.getSnapshot().inventory).toEqual([A, B_WORN, C])
  })

  it('ignores inventory:updated while inventory is null', () => {
    const { client, last } = connectedHarness()
    last().emit(updatedEvent([B_WORN]))
    expect(client.getSnapshot().inventory).toBeNull()
  })

  it('does not mutate the previous inventory array', () => {
    const { client, last } = harnessWithInventory()
    const before = client.getSnapshot().inventory
    last().emit(updatedEvent([B_WORN]))
    expect(before).toEqual([A, B, C])
  })
})

describe('WsClient removeItem', () => {
  it('sends item:remove with the objectId', () => {
    const h = connectedHarness()
    expect(h.client.removeItem('obj-1')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'item:remove', objectId: 'obj-1' }])
  })

  it('returns false and sends nothing when the socket is not connected', () => {
    const h = connectedHarness()
    h.last().readyState = SOCKET_CLOSED
    expect(h.client.removeItem('obj-1')).toBe(false)
    const errors = h.client.getSnapshot().errors
    expect(errors[errors.length - 1]?.kind).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })
})

describe('WsClient 착용 송신', () => {
  const CASES = [
    ['wear', 'item:wear'],
    ['wield', 'item:wield'],
    ['hold', 'item:hold'],
  ] as const

  it.each(CASES)('equipItem(%s)는 objectId만 실은 %s를 보낸다', (verb, type) => {
    const h = connectedHarness()
    expect(h.client.equipItem(verb, 'obj-1')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type, objectId: 'obj-1' }])
  })

  it.each(CASES)('equipItem(%s)는 미연결이면 false를 돌려주고 보내지 않는다', (verb) => {
    const h = connectedHarness()
    h.last().readyState = SOCKET_CLOSED
    expect(h.client.equipItem(verb, 'obj-1')).toBe(false)
    const errors = h.client.getSnapshot().errors
    expect(errors[errors.length - 1]?.kind).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })
})
