// 본인 인벤 상태 전이 — replaceById(같은 id 항목 제자리 교체, 모르는 id·변화 없음이면 같은 참조) 검증(스펙 §3.4 T-C4).
import { describe, it, expect } from 'vitest'
import { makeItemView } from '../test/inventoryFixtures.testutil.js'
import { replaceById, type InventoryState } from './inventoryState.js'

const A = makeItemView({ id: 'a', name: '단검' })
const B = makeItemView({ id: 'b', name: '갑옷' })
const C = makeItemView({ id: 'c', name: '물약' })
const B_WORN = makeItemView({ id: 'b', name: '갑옷', equipped: true, slot: 0 })

describe('replaceById', () => {
  it('replaces the item with the same id in place', () => {
    expect(replaceById([A, B, C], B_WORN)).toEqual([A, B_WORN, C])
  })

  it('keeps the position of every other item by reference', () => {
    const next = replaceById([A, B, C], B_WORN)
    expect(next[0]).toBe(A)
    expect(next[1]).toBe(B_WORN)
    expect(next[2]).toBe(C)
  })

  it('returns the same reference when no item has the id', () => {
    const before: InventoryState = [A, C]
    expect(replaceById(before, B_WORN)).toBe(before)
  })

  it('returns the same reference when the item is already that exact object', () => {
    const before: InventoryState = [A, B, C]
    expect(replaceById(before, B)).toBe(before)
  })

  it('returns the same reference for an empty inventory', () => {
    const before: InventoryState = []
    expect(replaceById(before, B_WORN)).toBe(before)
  })

  it('returns a new array and leaves the input untouched', () => {
    const before: InventoryState = Object.freeze([A, B, C])
    const next = replaceById(before, B_WORN)
    expect(next).not.toBe(before)
    expect(before).toEqual([A, B, C])
    expect(before[1]).toBe(B)
  })
})
