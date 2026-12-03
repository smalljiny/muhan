import { describe, it, expect } from 'vitest'
import { inventoryItemViewSchema } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { OINVIS } from '../world/hexFlags.js'
import { toInventoryItemView, toInventoryItemViews } from './inventoryView.js'

/**
 * 소유 문서 1건 → `InventoryItemView` 투영(spec §3.5). `inventory:added`와 스냅샷이 같은 투영을 쓴다.
 */
describe('toInventoryItemView', () => {
  it('id·name·equipped·slot만 싣는다', () => {
    const doc = makeObjectInstance({ _id: 'obj-7', name: '장검', equipped: true, slot: 3 })

    expect(toInventoryItemView(doc)).toEqual({ id: 'obj-7', name: '장검', equipped: true, slot: 3 })
  })

  it('미착용 문서는 slot null을 그대로 싣는다', () => {
    const doc = makeObjectInstance({ _id: 'obj-8', name: '단검' })

    expect(toInventoryItemView(doc)).toEqual({
      id: 'obj-8',
      name: '단검',
      equipped: false,
      slot: null,
    })
  })

  it('adjustment 등 다른 속성은 새지 않고 스키마(strict)를 통과한다(D8)', () => {
    const doc = makeObjectInstance({ _id: 'obj-9', adjustment: 3 })

    const view = toInventoryItemView(doc)

    expect(inventoryItemViewSchema.safeParse(view).success).toBe(true)
    expect(view).not.toHaveProperty('adjustment')
  })
})

/**
 * 라이브 인벤 전체 → 스냅샷 `items` 투영(spec §3.5, D14). 착용품을 포함한 전체를 입력 순서대로 싣고
 * OINVIS를 거르지 않는다.
 */
describe('toInventoryItemViews', () => {
  it('빈 인벤은 빈 배열이다', () => {
    expect(toInventoryItemViews([])).toEqual([])
  })

  it('착용품을 포함한 전체를 입력 순서대로 싣는다', () => {
    const inventory = [
      makeObjectInstance({ _id: 'obj-b', name: '방패', equipped: true, slot: 5 }),
      makeObjectInstance({ _id: 'obj-a', name: '단검' }),
      makeObjectInstance({ _id: 'obj-c', name: '단검' }),
    ]

    expect(toInventoryItemViews(inventory)).toEqual([
      { id: 'obj-b', name: '방패', equipped: true, slot: 5 },
      { id: 'obj-a', name: '단검', equipped: false, slot: null },
      { id: 'obj-c', name: '단검', equipped: false, slot: null },
    ])
  })

  it('OINVIS 아이템도 거르지 않는다(D14)', () => {
    const inventory = [
      makeObjectInstance({ _id: 'obj-i', name: '투명망토', flags: flagsHex(OINVIS) }),
    ]

    expect(toInventoryItemViews(inventory)).toEqual([
      { id: 'obj-i', name: '투명망토', equipped: false, slot: null },
    ])
  })
})
