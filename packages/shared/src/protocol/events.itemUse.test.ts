import { describe, it, expect, expectTypeOf } from 'vitest'
import { serverEventSchema } from './events.js'
import {
  deliverySchema,
  itemDeliverySchema,
  ITEM_DELIVERIES,
  wireSupportNoticeSchema,
  wireBuffNoticeSchema,
  wireDebuffNoticeSchema,
  type ItemDelivery,
  type SpellDelivery,
} from '../index.js'

/**
 * 아이템 사용 결과 와이어 계약 테스트(#205 OQ1, v28).
 * - 주문 효과: 기존 magic:cast에 선택 필드 delivery(생략 = cast)·notice(생략 = cast 문구)를 더해 재사용한다.
 * - 관찰·대상 통지(magic:observed 등)는 경로와 무관한 원문이라 바꾸지 않는다.
 * - 비효과 결과: item:consumed(본인)·item:observed{drink}(방)·item:bounced{drink|read|zap}(성향 튕김).
 *
 * events.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 events.equip.test.ts 선례대로 따로 둔다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

const validHit = {
  type: 'magic:cast',
  outcome: 'hit',
  spellName: '화염',
  targetName: '고블린',
  damage: 12,
  killed: false,
  targetHealth: { cells: 8, tier: 'yellow' },
}
const validSelf = {
  type: 'magic:cast',
  outcome: 'self',
  spellName: '화염',
  damage: 7,
  clampedToOne: false,
}
const validFailed = { type: 'magic:cast', outcome: 'failed', spellName: '화염' }
const validMageOnly = { type: 'magic:cast', outcome: 'mage-only', spellName: '지옥불' }
const validRestored = {
  type: 'magic:cast',
  outcome: 'restored',
  spellName: '회복',
  target: { kind: 'self' },
  effect: { kind: 'heal', amount: 5 },
}
const validDebuffed = {
  type: 'magic:cast',
  outcome: 'debuffed',
  spellName: '실명',
  targetName: '고블린',
  effect: 'blind',
  resisted: false,
}
const validBuffed = {
  type: 'magic:cast',
  outcome: 'buffed',
  spellName: '축복',
  target: { kind: 'self' },
  effect: 'bless',
  extended: false,
}

const DELIVERY_CASTS = [
  ['hit', validHit],
  ['self', validSelf],
  ['failed', validFailed],
  ['restored', validRestored],
  ['debuffed', validDebuffed],
  ['buffed', validBuffed],
] as const

describe('아이템 사용 결과 와이어 계약 (v28)', () => {
  describe('deliverySchema (전달 경로 단일 출처)', () => {
    it('cast와 아이템 경로 3종을 순서대로 담는다', () => {
      expect(deliverySchema.options).toEqual(['cast', 'scroll', 'potion', 'wand'])
      expect(ITEM_DELIVERIES).toEqual(['scroll', 'potion', 'wand'])
      expect(itemDeliverySchema.options).toEqual([...ITEM_DELIVERIES])
    })

    it('모르는 경로를 거부한다', () => {
      expect(deliverySchema.safeParse('staff').success).toBe(false)
      expect(itemDeliverySchema.safeParse('cast').success).toBe(false)
    })

    it('타입이 경로 리터럴 유니온이다', () => {
      expectTypeOf<SpellDelivery>().toEqualTypeOf<'cast' | 'scroll' | 'potion' | 'wand'>()
      expectTypeOf<ItemDelivery>().toEqualTypeOf<'scroll' | 'potion' | 'wand'>()
    })
  })

  describe('magic:cast delivery', () => {
    it.each(DELIVERY_CASTS)('%s는 delivery 생략(= cast)을 받는다', (_label, event) => {
      expect(accepts(event)).toBe(true)
    })

    it.each(
      DELIVERY_CASTS.flatMap(([label, event]) =>
        ITEM_DELIVERIES.map((delivery) => [label, delivery, event] as const),
      ),
    )('%s는 아이템 경로 delivery %s를 받는다', (_label, delivery, event) => {
      expect(serverEventSchema.parse({ ...event, delivery })).toEqual({ ...event, delivery })
    })

    it.each(DELIVERY_CASTS)(
      '%s는 delivery cast를 명시하면 거부한다(생략이 유일한 표현)',
      (_l, e) => {
        expect(accepts({ ...e, delivery: 'cast' })).toBe(false)
      },
    )

    it('mage-only는 delivery를 거부한다(아이템 경로는 도술사 검사를 건너뛴다)', () => {
      expect(accepts(validMageOnly)).toBe(true)
      expect(accepts({ ...validMageOnly, delivery: 'scroll' })).toBe(false)
    })
  })

  describe('magic:cast notice', () => {
    it.each(['item', 'itemAfflicted', 'silent'])(
      'restored는 notice %s를 delivery와 함께 받는다',
      (notice) => {
        expect(accepts({ ...validRestored, delivery: 'potion', notice })).toBe(true)
      },
    )

    it.each(['item', 'itemAnnounced'])('buffed는 notice %s를 delivery와 함께 받는다', (notice) => {
      expect(accepts({ ...validBuffed, delivery: 'potion', notice })).toBe(true)
    })

    it('debuffed는 notice silent를 delivery와 함께 받는다', () => {
      expect(accepts({ ...validDebuffed, delivery: 'scroll', notice: 'silent' })).toBe(true)
    })

    it.each([
      ['restored', validRestored, 'item'],
      ['buffed', validBuffed, 'item'],
      ['debuffed', validDebuffed, 'silent'],
    ] as const)('%s는 delivery 없는 notice를 거부한다', (_label, event, notice) => {
      expect(accepts({ ...event, notice })).toBe(false)
    })

    it.each([
      ['restored', validRestored, 'cast'],
      ['restored', validRestored, 'itemAnnounced'],
      ['buffed', validBuffed, 'cast'],
      ['buffed', validBuffed, 'silent'],
      ['debuffed', validDebuffed, 'cast'],
      ['debuffed', validDebuffed, 'item'],
    ] as const)('%s는 계열에 없는 notice %s를 거부한다', (_label, event, notice) => {
      expect(accepts({ ...event, delivery: 'scroll', notice })).toBe(false)
    })

    it.each([
      ['hit', validHit],
      ['self', validSelf],
      ['failed', validFailed],
    ] as const)('%s는 notice를 strict로 거부한다(공격은 delivery만)', (_label, event) => {
      expect(accepts({ ...event, delivery: 'wand', notice: 'item' })).toBe(false)
    })

    it('와이어 notice 열거는 서버 통지 키에서 cast를 뺀 값이다', () => {
      expect(wireSupportNoticeSchema.options).toEqual(['item', 'itemAfflicted', 'silent'])
      expect(wireBuffNoticeSchema.options).toEqual(['item', 'itemAnnounced'])
      expect(wireDebuffNoticeSchema.options).toEqual(['silent'])
    })
  })

  describe('관찰·대상 통지는 경로 필드를 싣지 않는다', () => {
    const actor = { characterId: 'char-2', name: '가람' }
    it.each([
      [
        'magic:observed',
        { type: 'magic:observed', actor, spellName: '화염', target: { kind: 'self' } },
      ],
      [
        'magic:received',
        { type: 'magic:received', actor, spellName: '회복', effect: { kind: 'heal', amount: 3 } },
      ],
      [
        'magic:buffReceived',
        { type: 'magic:buffReceived', actor, spellName: '축복', effect: 'bless' },
      ],
      [
        'magic:buffObserved',
        {
          type: 'magic:buffObserved',
          actor,
          spellName: '축복',
          effect: 'bless',
          target: { kind: 'self' },
        },
      ],
      [
        'magic:debuffObserved',
        {
          type: 'magic:debuffObserved',
          actor,
          spellName: '실명',
          effect: 'blind',
          targetName: '고블린',
          resisted: false,
        },
      ],
    ])('%s는 delivery를 strict로 거부한다', (_label, event) => {
      expect(accepts(event)).toBe(true)
      expect(accepts({ ...event, delivery: 'scroll' })).toBe(false)
    })
  })

  describe('item:consumed', () => {
    const valid = { type: 'item:consumed', action: 'drink', itemName: '회복약' }

    it.each(['drink', 'read'])('action %s를 받는다', (action) => {
      expect(serverEventSchema.parse({ ...valid, action })).toEqual({ ...valid, action })
    })

    it.each([
      ['action zap(원본 소비 문구 없음)', { action: 'zap' }],
      ['action wear', { action: 'wear' }],
      ['itemName 숫자', { itemName: 1 }],
      ['미지 필드 correlationId', { correlationId: 'c1' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...valid, ...patch })).toBe(false)
    })

    it('itemName이 없으면 거부한다', () => {
      expect(accepts({ type: 'item:consumed', action: 'drink' })).toBe(false)
    })
  })

  describe('item:bounced 아이템 사용 action', () => {
    it.each(['drink', 'read', 'zap'])('action %s를 받는다', (action) => {
      const event = { type: 'item:bounced', action, itemName: '회복약' }
      expect(serverEventSchema.parse(event)).toEqual(event)
    })
  })

  describe('item:observed drink', () => {
    const actor = { characterId: 'char-2', name: '가람' }
    const valid = {
      type: 'item:observed',
      actor,
      action: 'drink',
      itemNames: ['회복약'],
      containerName: null,
      amount: null,
      wearflag: null,
    }

    it('물약 하나를 먹은 관찰을 받는다', () => {
      expect(serverEventSchema.parse(valid)).toEqual(valid)
    })

    it.each([
      ['이름 없음', { itemNames: [] }],
      ['이름 둘', { itemNames: ['회복약', '해독약'] }],
      ['containerName', { containerName: '가방' }],
      ['amount', { amount: 3 }],
      ['wearflag', { wearflag: 1 }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...valid, ...patch })).toBe(false)
    })
  })
})
