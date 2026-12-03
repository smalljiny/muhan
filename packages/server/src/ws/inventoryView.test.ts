import { describe, it, expect } from 'vitest'
import { inventoryItemViewSchema } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { toInventoryItemView } from './inventoryView.js'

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
