import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 소지품·줍기 이벤트(`inventory:snapshot`·`inventory:added`·`inventory:removed`·`item:got`) 계약 테스트.
 *
 * events.test.ts가 프로젝트 상한(800줄)을 넘겨 있어 events.item.test.ts 선례대로 "소지품" 축으로 따로
 * 둔다. 대상 스키마는 같은 `serverEventSchema`다.
 */
describe('serverEventSchema (소지품 이벤트)', () => {
  /** 최소 유효 InventoryItemView — 케이스마다 다른 필드만 덮어쓴다. */
  const item = { id: 'obj-1', name: '단검', equipped: false, slot: null }

  describe('inventory:snapshot', () => {
    const validSnapshot = {
      type: 'inventory:snapshot',
      reason: 'list',
      items: [item, { id: 'obj-2', name: '갑옷', equipped: true, slot: 3 }],
    }

    it('reason·items를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(validSnapshot)).toEqual(validSnapshot)
    })

    it.each(['entry', 'list'])('reason %s를 허용한다', (reason) => {
      expect(serverEventSchema.safeParse({ ...validSnapshot, reason }).success).toBe(true)
    })

    it('inventory:snapshot은 reason death를 받는다', () => {
      const deathSnapshot = { ...validSnapshot, reason: 'death' }
      expect(serverEventSchema.parse(deathSnapshot)).toEqual(deathSnapshot)
    })

    it('빈 items를 허용한다', () => {
      expect(serverEventSchema.safeParse({ ...validSnapshot, items: [] }).success).toBe(true)
    })

    it.each([
      ['reason 열거 밖', { reason: 'login' }],
      ['reason 누락 대신 undefined', { reason: undefined }],
      ['items 배열 아님', { items: item }],
      ['미지 필드', { correlationId: 'i1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validSnapshot, ...patch }).success).toBe(false)
    })

    it.each([
      ['slot 소수', { slot: 1.5 }],
      ['slot 문자열', { slot: '1' }],
      ['equipped 불리언 아님', { equipped: 'no' }],
      ['id 빈 문자열', { id: '' }],
      ['name 문자열 아님', { name: 1 }],
      ['item 미지 필드', { adjustment: 2 }],
    ])('items 원소의 %s를 거부한다', (_label, patch) => {
      expect(
        serverEventSchema.safeParse({ ...validSnapshot, items: [{ ...item, ...patch }] }).success,
      ).toBe(false)
    })

    it('items 원소의 slot 누락을 거부한다 (null로 명시해야 한다)', () => {
      const { slot: _slot, ...withoutSlot } = item
      expect(serverEventSchema.safeParse({ ...validSnapshot, items: [withoutSlot] }).success).toBe(
        false,
      )
    })
  })

  describe('inventory:added', () => {
    const validAdded = { type: 'inventory:added', item, index: 0 }

    it('item·index를 그대로 싣고 통과한다 (slot null 허용)', () => {
      expect(serverEventSchema.parse(validAdded)).toEqual(validAdded)
    })

    it('양의 정수 index를 허용한다', () => {
      expect(serverEventSchema.safeParse({ ...validAdded, index: 3 }).success).toBe(true)
    })

    it('정수 slot을 허용한다', () => {
      expect(
        serverEventSchema.safeParse({ ...validAdded, item: { ...item, equipped: true, slot: 0 } })
          .success,
      ).toBe(true)
    })

    it.each([
      ['item 누락', { item: undefined }],
      ['item 미지 필드', { item: { ...item, extra: true } }],
      ['미지 필드', { correlationId: 'g1' }],
      ['index 누락', { index: undefined }],
      ['index 음수', { index: -1 }],
      ['index 소수', { index: 1.5 }],
      ['index 문자열', { index: '0' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validAdded, ...patch }).success).toBe(false)
    })
  })

  describe('inventory:removed', () => {
    const validRemoved = { type: 'inventory:removed', ids: ['obj-1'] }

    it('ids를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(validRemoved)).toEqual(validRemoved)
    })

    it('여러 id를 허용한다', () => {
      expect(serverEventSchema.safeParse({ ...validRemoved, ids: ['obj-1', 'obj-2'] }).success).toBe(
        true,
      )
    })

    it.each([
      ['빈 ids', { ids: [] }],
      ['빈 문자열 id', { ids: [''] }],
      ['ids 배열 아님', { ids: 'obj-1' }],
      ['ids 누락', { ids: undefined }],
      ['미지 필드', { correlationId: 'r1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validRemoved, ...patch }).success).toBe(false)
    })
  })

  describe('item:got', () => {
    const validGot = { type: 'item:got', itemName: '단검' }

    it('itemName을 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(validGot)).toEqual(validGot)
    })

    it.each([
      ['itemName 문자열 아님', { itemName: 1 }],
      ['미지 필드', { correlationId: 'g1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(serverEventSchema.safeParse({ ...validGot, ...patch }).success).toBe(false)
    })

    it('itemName 누락을 거부한다', () => {
      expect(serverEventSchema.safeParse({ type: 'item:got' }).success).toBe(false)
    })
  })
})
