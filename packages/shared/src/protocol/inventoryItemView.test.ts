import { describe, expect, it } from 'vitest'
import {
  inventoryItemViewSchema,
  itemEquipVerbSchema,
  itemUseVerbSchema,
} from './inventoryItemView.js'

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

// 소지품 뷰 equipVerb(v97, #559) — 그 물건을 착용하는 명령의 종류. 착용할 수 없는 물건은 필드를 생략한다.
describe('inventoryItemViewSchema equipVerb', () => {
  it.each(['wear', 'wield', 'hold'] as const)('equipVerb %s를 그대로 통과시킨다', (equipVerb) => {
    expect(inventoryItemViewSchema.parse({ ...BASE, equipVerb })).toEqual({ ...BASE, equipVerb })
  })

  it.each(['wear', 'wield', 'hold'] as const)(
    'useVerb와 equipVerb %s를 함께 받는다',
    (equipVerb) => {
      const item = { ...BASE, useVerb: 'drink', equipVerb }
      expect(inventoryItemViewSchema.parse(item)).toEqual(item)
    },
  )

  it('생략한 항목을 받고 결과에 equipVerb 키를 만들지 않는다', () => {
    expect(Object.hasOwn(inventoryItemViewSchema.parse(BASE), 'equipVerb')).toBe(false)
  })

  it.each([null, 'remove'])('그 밖의 값 %j는 거부한다', (equipVerb) => {
    expect(inventoryItemViewSchema.safeParse({ ...BASE, equipVerb }).success).toBe(false)
  })

  it('착용 동사 열거는 wear·wield·hold 세 가지다', () => {
    expect(itemEquipVerbSchema.options).toEqual(['wear', 'wield', 'hold'])
  })
})
