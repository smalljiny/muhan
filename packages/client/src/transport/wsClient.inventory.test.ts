// WsClient 본인 인벤 상태 — inventory:snapshot이 통째로 교체하고, inventory:added가 index 위치에 끼우며,
// progress:studied가 소비 항목을, inventory:removed가 나열한 항목을 뺀다. 재연결 구간에는 직전 값을 유지한다(stats 선례).
import { describe, it, expect } from 'vitest'
import type { InventoryItemView, ServerEvent } from 'shared'
import {
  inventoryAddedEvent,
  inventorySnapshotEvent,
  makeItemView,
  studiedEvent,
} from '../test/inventoryFixtures.testutil.js'
import { connectedHarness, makeHarness } from '../test/wsHarness.testutil.js'

const A = makeItemView({ id: 'a', name: '단검' })
const B = makeItemView({ id: 'b', name: '투구', equipped: true, slot: 6 })
const C = makeItemView({ id: 'c', name: '물약' })
const NEW = makeItemView({ id: 'n', name: '반지' })
// 모든 항목이 앞 스냅샷과 다르다 — 누적·병합 버그가 남긴 값이 드러나게 한다.
const X = makeItemView({ id: 'x', name: '갑옷', equipped: true, slot: 0 })
const Y = makeItemView({ id: 'y', name: '책' })

/** 제거 델타 — 버리기·넣기 등으로 소지품에서 빠진 항목 id 목록. */
function removedEvent(ids: [string, ...string[]]): Extract<ServerEvent, { type: 'inventory:removed' }> {
  return { type: 'inventory:removed', ids }
}

const TRANSIENT_ERROR: ServerEvent = { type: 'error', code: 'rule_rejected', message: 'no' }

/** 스냅샷 [A, B, C]로 인벤 상태를 세운 하네스. */
function harnessWithInventory(items: readonly InventoryItemView[] = [A, B, C]) {
  const h = connectedHarness()
  h.last().emit(inventorySnapshotEvent('entry', items))
  return h
}

describe('WsClient inventory state', () => {
  it('starts with inventory null', () => {
    const { client } = makeHarness()
    expect(client.getSnapshot().inventory).toBeNull()
  })

  it.each(['entry', 'list'] as const)(
    'replaces inventory with %s snapshot items in order',
    (reason) => {
      const { client, last } = connectedHarness()
      last().emit(inventorySnapshotEvent(reason, [C, A, B]))
      expect(client.getSnapshot().inventory).toEqual([C, A, B])
    },
  )

  it('reason death 스냅샷도 소지품을 통째로 교체한다', () => {
    // 교체 경로는 reason을 보지 않는다 — 사망 뒤 최신 라이브 소지품이 앞 상태를 그대로 대신한다.
    const { client, last } = harnessWithInventory()
    last().emit(inventorySnapshotEvent('death', [X, Y]))
    expect(client.getSnapshot().inventory).toEqual([X, Y])
  })

  it('replaces the whole inventory on a second snapshot', () => {
    const { client, last } = harnessWithInventory()
    last().emit(inventorySnapshotEvent('list', [X, Y]))
    expect(client.getSnapshot().inventory).toEqual([X, Y])
  })

  it.each([
    ['front', 0, [NEW, A, B, C]],
    ['middle', 1, [A, NEW, B, C]],
    ['end', 3, [A, B, C, NEW]],
    ['clamped past the end', 10, [A, B, C, NEW]],
  ] as const)('inserts inventory:added at the %s', (_label, index, expected) => {
    const { client, last } = harnessWithInventory()
    last().emit(inventoryAddedEvent(NEW, index))
    expect(client.getSnapshot().inventory).toEqual(expected)
  })

  it('ignores inventory:added while inventory is null', () => {
    const { client, last } = connectedHarness()
    last().emit(inventoryAddedEvent(NEW, 0))
    expect(client.getSnapshot().inventory).toBeNull()
  })

  it('removes the consumed item on progress:studied', () => {
    const { client, last } = harnessWithInventory()
    last().emit(studiedEvent('b'))
    expect(client.getSnapshot().inventory).toEqual([A, C])
  })

  it('keeps the inventory reference when progress:studied matches no item', () => {
    const { client, last } = harnessWithInventory()
    const before = client.getSnapshot().inventory
    last().emit(studiedEvent('missing'))
    expect(client.getSnapshot().inventory).toBe(before)
  })

  it('does not notify for the inventory itself when progress:studied matches no item', () => {
    const { client, last } = harnessWithInventory()
    let notified = 0
    client.subscribe(() => notified++)
    last().emit(studiedEvent('missing'))
    // 이벤트 기록 1회만 통지된다 — 인벤 상태는 바뀌지 않았으니 추가 통지가 없다.
    expect(notified).toBe(1)
  })

  it('keeps inventory null on progress:studied while inventory is null', () => {
    const { client, last } = connectedHarness()
    last().emit(studiedEvent('a'))
    expect(client.getSnapshot().inventory).toBeNull()
  })

  it('removes every listed item on inventory:removed with one notification', () => {
    const { client, last } = harnessWithInventory()
    let notified = 0
    client.subscribe(() => notified++)
    last().emit(removedEvent(['a', 'c']))
    expect(client.getSnapshot().inventory).toEqual([B])
    // 이벤트 기록 1회 + 인벤 상태 1회 — id마다 따로 통지하지 않는다.
    expect(notified).toBe(2)
  })

  it('keeps the inventory reference and does not notify when inventory:removed matches no item', () => {
    const { client, last } = harnessWithInventory()
    const before = client.getSnapshot().inventory
    let notified = 0
    client.subscribe(() => notified++)
    last().emit(removedEvent(['missing', 'gone']))
    expect(client.getSnapshot().inventory).toBe(before)
    expect(notified).toBe(1)
  })

  it('ignores inventory:removed while inventory is null', () => {
    const { client, last } = connectedHarness()
    last().emit(removedEvent(['a']))
    expect(client.getSnapshot().inventory).toBeNull()
  })

  it('never mutates a previous inventory array', () => {
    const { client, last } = harnessWithInventory()
    const first = client.getSnapshot().inventory
    last().emit(inventoryAddedEvent(NEW, 1))
    const second = client.getSnapshot().inventory
    last().emit(studiedEvent('a'))
    const third = client.getSnapshot().inventory
    last().emit(inventorySnapshotEvent('list', [X]))

    expect(second).not.toBe(first)
    expect(third).not.toBe(second)
    expect(first).toEqual([A, B, C])
    expect(second).toEqual([A, NEW, B, C])
    expect(third).toEqual([NEW, B, C])
    expect(client.getSnapshot().inventory).toEqual([X])
  })

  it('keeps inventory across disconnect, reconnect and socket close until the next entry snapshot', () => {
    const { client, last } = harnessWithInventory()
    const before = client.getSnapshot().inventory

    client.disconnect()
    expect(client.getSnapshot().inventory).toBe(before)

    client.reconnect()
    last().fireOpen()
    expect(client.getSnapshot().inventory).toBe(before)

    // 서버 쪽에서 소켓이 닫힌 경우.
    last().close()
    expect(client.getSnapshot().inventory).toBe(before)

    client.reconnect()
    last().fireOpen()
    last().emit(inventorySnapshotEvent('entry', [X, Y]))
    expect(client.getSnapshot().inventory).toEqual([X, Y])
  })

  it('records inventory events in the event log as before', () => {
    const { client, last } = connectedHarness()
    last().emit(inventorySnapshotEvent('entry', [A]))
    last().emit(inventoryAddedEvent(NEW, 1))
    last().emit(studiedEvent('a'))
    expect(client.getSnapshot().events.map((e) => e.event.type)).toEqual([
      'inventory:snapshot',
      'inventory:added',
      'progress:studied',
    ])
  })

  it.each([
    ['inventory:snapshot', inventorySnapshotEvent('list', [A])],
    ['inventory:added', inventoryAddedEvent(NEW, 0)],
    ['progress:studied', studiedEvent('a')],
  ] as const)('%s clears a transient lastError', (_type, event) => {
    const { client, last } = harnessWithInventory([A])
    last().emit(TRANSIENT_ERROR)
    expect(client.getSnapshot().session.lastError?.code).toBe('rule_rejected')
    last().emit(event)
    expect(client.getSnapshot().session.lastError).toBeNull()
  })
})
