import { describe, expect, it } from 'vitest'
import { inventoryItemViewSchema, itemUseVerbSchema } from './inventoryItemView.js'

// 소지품 뷰 useVerb(v29, #205 T12.2) — 물약·두루마리·막대만 싣는 사용 동사. 그 밖의 종류는 필드를 생략한다.
const BASE = { id: 'o1', name: '회복단', equipped: false, slot: null }

describe('inventoryItemViewSchema useVerb', () => {
  it.each(['drink', 'read', 'zap'] as const)('useVerb %s를 받는다', (useVerb) => {
    expect(inventoryItemViewSchema.safeParse({ ...BASE, useVerb }).success).toBe(true)
  })

  it('useVerb 생략(사용 동사 없는 종류)을 받는다', () => {
    expect(inventoryItemViewSchema.safeParse(BASE).success).toBe(true)
  })

  it.each(['use', 'wear', null, ''])('그 밖의 값 %j는 거부한다', (useVerb) => {
    expect(inventoryItemViewSchema.safeParse({ ...BASE, useVerb }).success).toBe(false)
  })

  it('사용 동사 열거는 drink·read·zap 세 가지다', () => {
    expect(itemUseVerbSchema.options).toEqual(['drink', 'read', 'zap'])
  })
})
