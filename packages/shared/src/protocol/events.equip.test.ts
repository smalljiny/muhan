import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'

/**
 * 착용 이벤트(`inventory:updated`·`item:equipped`·`item:unequipped`·`item:burned`·`item:bounced`)와
 * `item:observed` 착용 action 확장·`inventory:snapshot` reason `equipment` 계약 테스트(스펙 §3.2, v27).
 *
 * events.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 events.item.test.ts 선례대로 따로 둔다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

const ITEM_VIEW = { id: 'obj-1', name: '가죽갑옷', equipped: true, slot: 0 }

describe('serverEventSchema (착용 이벤트)', () => {
  describe('inventory:updated', () => {
    const valid = { type: 'inventory:updated', items: [ITEM_VIEW] }

    it('items를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it('미착용(slot null) 항목을 허용한다', () => {
      expect(accepts({ ...valid, items: [{ ...ITEM_VIEW, equipped: false, slot: null }] })).toBe(
        true,
      )
    })

    it('명령 없이 온 갱신의 refresh 표지를 그대로 싣고 통과한다', () => {
      const refreshed = { ...valid, refresh: true }
      expect(serverEventSchema.parse(refreshed)).toEqual(refreshed)
    })

    it.each([
      ['true가 아닌 refresh', { refresh: false }],
      ['빈 items', { items: [] }],
      ['항목 미지 필드', { items: [{ ...ITEM_VIEW, adjustment: 1 }] }],
      ['항목 id 빈 문자열', { items: [{ ...ITEM_VIEW, id: '' }] }],
      ['미지 필드 correlationId', { correlationId: 'c1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...valid, ...patch })).toBe(false)
    })
  })

  describe('item:equipped', () => {
    const valid = { type: 'item:equipped', action: 'wear', items: ['가죽갑옷'], wearflag: 1 }

    it('action·items·wearflag를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it('`모두` 착용은 wear + wearflag null을 허용한다', () => {
      expect(accepts({ ...valid, items: ['가죽갑옷', '투구'], wearflag: null })).toBe(true)
    })

    it.each(['wield', 'hold'])('action %s는 wearflag null로 통과한다', (action) => {
      expect(accepts({ ...valid, action, wearflag: null })).toBe(true)
    })

    it.each([
      ['wield에 wearflag 값', { action: 'wield', wearflag: 20 }],
      ['hold에 wearflag 값', { action: 'hold', wearflag: 17 }],
      ['action 열거 밖', { action: 'remove' }],
      ['빈 items', { items: [] }],
      ['wearflag 소수', { wearflag: 1.5 }],
      ['wearflag 누락', { wearflag: undefined }],
      ['wearflag 0(슬롯 범위 밖)', { wearflag: 0 }],
      ['wearflag 21(MAXWEAR 초과)', { wearflag: 21 }],
      ['이름 둘에 wearflag 값', { items: ['가죽갑옷', '투구'], wearflag: 1 }],
      ['미지 필드 correlationId', { correlationId: 'c1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...valid, ...patch })).toBe(false)
    })
  })

  describe('item:unequipped', () => {
    const valid = { type: 'item:unequipped', items: ['가죽갑옷'] }

    it('items를 그대로 싣고 통과한다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it.each([
      ['빈 items', { items: [] }],
      ['items 원소 문자열 아님', { items: [1] }],
      ['미지 필드 correlationId', { correlationId: 'c1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...valid, ...patch })).toBe(false)
    })
  })

  describe('item:burned', () => {
    const valid = { type: 'item:burned', action: 'wear', itemName: '가죽갑옷' }

    it.each(['wear', 'wield'])('action %s를 허용한다', (action) => {
      expect(serverEventSchema.parse({ ...valid, action })).toEqual({ ...valid, action })
    })

    it.each([
      ['action hold', { action: 'hold' }],
      ['itemName 누락', { itemName: undefined }],
      ['미지 필드 correlationId', { correlationId: 'c1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...valid, ...patch })).toBe(false)
    })
  })

  describe('item:bounced', () => {
    const valid = { type: 'item:bounced', action: 'wear', itemName: '가죽갑옷' }

    it.each(['wear', 'wield', 'hold'])('action %s를 허용한다', (action) => {
      expect(serverEventSchema.parse({ ...valid, action })).toEqual({ ...valid, action })
    })

    it.each([
      ['action remove', { action: 'remove' }],
      ['itemName 숫자', { itemName: 1 }],
      ['미지 필드 correlationId', { correlationId: 'c1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...valid, ...patch })).toBe(false)
    })
  })

  describe('item:observed (착용 확장)', () => {
    const valid = {
      type: 'item:observed',
      actor: { characterId: 'char-1', name: '무한도사' },
      action: 'wear',
      itemNames: ['가죽갑옷'],
      containerName: null,
      amount: null,
      wearflag: 1,
    }

    it('단일 착용은 wearflag 값을 싣고 통과한다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it('`모두` 착용은 wear + wearflag null을 허용한다', () => {
      expect(accepts({ ...valid, wearflag: null })).toBe(true)
    })

    it.each(['remove', 'wield', 'hold', 'bounce', 'get', 'drop', 'put', 'take'])(
      'action %s는 wearflag null로 통과한다',
      (action) => {
        expect(accepts({ ...valid, action, wearflag: null })).toBe(true)
      },
    )

    it.each([
      ['remove에 wearflag 값', { action: 'remove', wearflag: 1 }],
      ['get에 wearflag 값', { action: 'get', wearflag: 1 }],
      ['bounce에 wearflag 값', { action: 'bounce', wearflag: 1 }],
      ['wearflag 소수', { wearflag: 1.5 }],
      ['wearflag 0(슬롯 범위 밖)', { wearflag: 0 }],
      ['wearflag 21(MAXWEAR 초과)', { wearflag: 21 }],
      ['이름 둘에 wearflag 값', { itemNames: ['가죽갑옷', '투구'], wearflag: 1 }],
      [
        '착용 계열에 빈 itemNames + amount',
        { action: 'remove', itemNames: [], amount: 1, wearflag: null },
      ],
      ['착용 계열에 containerName', { action: 'hold', containerName: '보따리', wearflag: null }],
      ['착용 계열에 amount', { action: 'bounce', amount: 3, wearflag: null }],
      ['action 열거 밖', { action: 'eat', wearflag: null }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...valid, ...patch })).toBe(false)
    })

    it('wearflag 경계 20(MAXWEAR)은 통과한다', () => {
      expect(accepts({ ...valid, wearflag: 20 })).toBe(true)
    })

    it('비착용 action의 기존 형태(`냥` 버리기·넣기)는 그대로 통과한다', () => {
      expect(accepts({ ...valid, action: 'drop', itemNames: [], amount: 5, wearflag: null })).toBe(
        true,
      )
      expect(accepts({ ...valid, action: 'put', containerName: '보따리', wearflag: null })).toBe(
        true,
      )
    })

    it('wearflag 누락을 거부한다', () => {
      const { wearflag: _wearflag, ...withoutWearflag } = valid
      expect(accepts({ ...withoutWearflag, action: 'get' })).toBe(false)
    })
  })

  describe('inventory:snapshot (reason 확장)', () => {
    it('reason equipment를 받는다', () => {
      const valid = { type: 'inventory:snapshot', reason: 'equipment', items: [ITEM_VIEW] }
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it('기존 reason entry·list도 그대로 받는다', () => {
      expect(accepts({ type: 'inventory:snapshot', reason: 'entry', items: [] })).toBe(true)
      expect(accepts({ type: 'inventory:snapshot', reason: 'list', items: [] })).toBe(true)
    })

    it('열거 밖 reason을 거부한다', () => {
      expect(accepts({ type: 'inventory:snapshot', reason: 'wear', items: [] })).toBe(false)
    })
  })
})
