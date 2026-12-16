import { describe, it, expect } from 'vitest'
import { inventoryItemViewSchema } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { OINVIS } from '../world/hexFlags.js'
import { ARMOR, KEY, LIGHTSOURCE, POTION, SCROLL, SHARP, WAND } from '../items/taxonomy.js'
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
 * 종류별 사용 동사(v29, #205 T12.2) — 물약 drink·두루마리 read·막대 zap만 싣고, 그 밖의 종류는 필드를 생략한다.
 */
describe('toInventoryItemView useVerb', () => {
  it.each([
    [POTION, 'drink'],
    [SCROLL, 'read'],
    [WAND, 'zap'],
  ] as const)('type %i는 useVerb %s를 싣고 스키마를 통과한다', (type, useVerb) => {
    const view = toInventoryItemView(makeObjectInstance({ _id: 'obj-u', name: '회복단', type }))

    expect(view).toEqual({ id: 'obj-u', name: '회복단', equipped: false, slot: null, useVerb })
    expect(inventoryItemViewSchema.safeParse(view).success).toBe(true)
  })

  it.each([SHARP, ARMOR, KEY, LIGHTSOURCE])('type %i는 useVerb 필드가 없다', (type) => {
    expect(toInventoryItemView(makeObjectInstance({ type }))).not.toHaveProperty('useVerb')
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
