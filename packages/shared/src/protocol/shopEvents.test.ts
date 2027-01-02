import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import { shopListEventSchema, shopObservedEventSchema, shopResultEventSchema } from '../index.js'

/**
 * 상점 결과·관찰 이벤트 와이어 계약 테스트(shop-commands 스펙 §3.2 D2, 계획 P2, v32).
 * - shop:list — 창고 물건 이름과 사는 값, 종류(v103). 알려 줄 종류가 없으면 null이고 필드는 늘 있다.
 * - shop:result — 본인 결과. lucky는 sell만, broken·downgraded는 repair만, valueKind와 objectId는
 *   value에서 필수이고 다른 action에서는 불허한다(objectId는 v100).
 * - shop:observed — 관찰자 통지. actor는 occupantRef, phase는 repair에서만 필수다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

const NON_REPAIR = ['buy', 'sell', 'value'] as const
/** 가치 결과에만 있는 필수 필드. 다른 규칙을 볼 때 이것이 없어서 거부되지 않게 채운다. */
const VALUE_FIELDS = { valueKind: 'pawn', objectId: 'obj-1' } as const
const actor = { characterId: 'c1', name: '홍길동' }
/** 품목의 종류 — 감정 결과의 weaponClass와 category에서 weapon, misc, none을 뺀 값이다. */
const ITEM_KINDS = [
  'sharp',
  'thrust',
  'blunt',
  'pole',
  'missile',
  'armor',
  'potion',
  'scroll',
  'wand',
  'container',
  'key',
  'light',
] as const

describe('serverEventSchema (shop:list)', () => {
  it('품목 목록을 받는다(빈 목록 포함)', () => {
    expect(
      accepts({
        type: 'shop:list',
        items: [
          { name: '단검', price: 0, kind: null },
          { name: '갑옷', price: 300, kind: null },
        ],
      }),
    ).toBe(true)
    expect(accepts({ type: 'shop:list', items: [] })).toBe(true)
  })

  it('빈 이름·음수·소수 가격과 여분 필드, items 누락을 거부한다', () => {
    expect(accepts({ type: 'shop:list', items: [{ name: '', price: 1, kind: null }] })).toBe(false)
    expect(accepts({ type: 'shop:list', items: [{ name: '단검', price: -1, kind: null }] })).toBe(
      false,
    )
    expect(accepts({ type: 'shop:list', items: [{ name: '단검', price: 1.5, kind: null }] })).toBe(
      false,
    )
    expect(
      accepts({ type: 'shop:list', items: [{ name: '단검', price: 1, kind: null, x: 1 }] }),
    ).toBe(false)
    expect(accepts({ type: 'shop:list', items: [], x: 1 })).toBe(false)
    expect(accepts({ type: 'shop:list' })).toBe(false)
  })

  it.each([...ITEM_KINDS, null])('종류 %s를 그대로 싣는다', (kind) => {
    const event = { type: 'shop:list', items: [{ name: '물건', price: 1, kind }] }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('종류가 없으면 거부한다', () => {
    expect(accepts({ type: 'shop:list', items: [{ name: '물건', price: 1 }] })).toBe(false)
  })

  // 회귀 시험이다. 필드가 없던 때에도 strict라 거부했다.
  it.each(['weapon', 'misc', 'none', '', 'sword'])('종류 "%s"를 거부한다', (kind) => {
    expect(accepts({ type: 'shop:list', items: [{ name: '물건', price: 1, kind }] })).toBe(false)
  })

  it('스키마를 index에서 export한다', () => {
    expect(shopListEventSchema.safeParse({ type: 'shop:list', items: [] }).success).toBe(true)
  })
})

describe('serverEventSchema (shop:result)', () => {
  it('사 결과를 받는다', () => {
    expect(accepts({ type: 'shop:result', action: 'buy', item: '단검', amount: 10 })).toBe(true)
  })

  it('팔아 결과를 lucky 있이·없이 받는다', () => {
    expect(accepts({ type: 'shop:result', action: 'sell', item: '단검', amount: 5 })).toBe(true)
    expect(
      accepts({ type: 'shop:result', action: 'sell', item: '단검', amount: 10, lucky: true }),
    ).toBe(true)
  })

  it.each(['pawn', 'repair'] as const)('가치 결과를 valueKind %s로 받는다', (valueKind) => {
    const event = {
      type: 'shop:result',
      action: 'value',
      item: '단검',
      amount: 5,
      valueKind,
      objectId: 'obj-1',
    }
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  // 빈 값의 거부는 회귀 시험이다. 필드가 없던 때에도 strict라 거부했다.
  it.each([{}, { objectId: '' }])('value에 objectId가 없거나 비면 거부한다(%j)', (fields) => {
    expect(
      shopResultEventSchema.safeParse({
        type: 'shop:result',
        action: 'value',
        item: '단검',
        amount: 5,
        valueKind: 'pawn',
        ...fields,
      }).success,
    ).toBe(false)
  })

  // 회귀 시험이다. 필드가 없던 때에도 strict라 거부했다.
  it.each(['buy', 'sell', 'repair'] as const)('%s의 objectId를 거부한다', (action) => {
    expect(
      shopResultEventSchema.safeParse({
        type: 'shop:result',
        action,
        item: '단검',
        amount: 5,
        objectId: 'obj-1',
      }).success,
    ).toBe(false)
  })

  it('수리 결과를 broken·downgraded 각각과 함께 받는다', () => {
    expect(accepts({ type: 'shop:result', action: 'repair', item: '갑옷', amount: 7 })).toBe(true)
    expect(
      accepts({ type: 'shop:result', action: 'repair', item: '갑옷', amount: 7, broken: true }),
    ).toBe(true)
    expect(
      accepts({ type: 'shop:result', action: 'repair', item: '갑옷', amount: 7, downgraded: true }),
    ).toBe(true)
  })

  it.each(['buy', 'value', 'repair'] as const)('%s의 lucky를 거부한다', (action) => {
    const base = action === 'value' ? VALUE_FIELDS : {}
    expect(
      shopResultEventSchema.safeParse({
        type: 'shop:result',
        action,
        item: '단검',
        amount: 5,
        lucky: true,
        ...base,
      }).success,
    ).toBe(false)
  })

  it.each(NON_REPAIR)('%s의 broken·downgraded를 거부한다', (action) => {
    const base = action === 'value' ? VALUE_FIELDS : {}
    for (const flag of ['broken', 'downgraded'] as const) {
      expect(
        shopResultEventSchema.safeParse({
          type: 'shop:result',
          action,
          item: '단검',
          amount: 5,
          [flag]: true,
          ...base,
        }).success,
      ).toBe(false)
    }
  })

  it('value에 valueKind가 없으면 거부한다', () => {
    expect(
      shopResultEventSchema.safeParse({
        type: 'shop:result',
        action: 'value',
        item: '단검',
        amount: 5,
        objectId: 'obj-1',
      }).success,
    ).toBe(false)
  })

  it.each(['buy', 'sell', 'repair'] as const)('%s의 valueKind를 거부한다', (action) => {
    expect(
      shopResultEventSchema.safeParse({
        type: 'shop:result',
        action,
        item: '단검',
        amount: 5,
        valueKind: 'pawn',
      }).success,
    ).toBe(false)
  })

  it('broken과 downgraded가 동시에 true면 거부한다', () => {
    expect(
      shopResultEventSchema.safeParse({
        type: 'shop:result',
        action: 'repair',
        item: '갑옷',
        amount: 7,
        broken: true,
        downgraded: true,
      }).success,
    ).toBe(false)
  })

  it('미지 action(list 포함)·빈 item·음수·소수 amount·미지 valueKind·여분 필드를 거부한다', () => {
    expect(accepts({ type: 'shop:result', action: 'list', item: '단검', amount: 5 })).toBe(false)
    expect(accepts({ type: 'shop:result', action: 'buy', item: '', amount: 5 })).toBe(false)
    expect(accepts({ type: 'shop:result', action: 'buy', item: '단검', amount: -1 })).toBe(false)
    expect(accepts({ type: 'shop:result', action: 'buy', item: '단검', amount: 1.5 })).toBe(false)
    expect(
      accepts({
        type: 'shop:result',
        action: 'value',
        item: '단검',
        amount: 5,
        ...VALUE_FIELDS,
        valueKind: 'x',
      }),
    ).toBe(false)
    expect(accepts({ type: 'shop:result', action: 'buy', item: '단검', amount: 5, x: 1 })).toBe(
      false,
    )
  })
})

describe('serverEventSchema (shop:observed)', () => {
  it.each(NON_REPAIR)('%s 관찰 통지를 phase 없이 받는다', (action) => {
    expect(accepts({ type: 'shop:observed', action, actor, item: '단검' })).toBe(true)
  })

  it.each(NON_REPAIR)('%s에 phase가 있으면 거부한다', (action) => {
    expect(
      shopObservedEventSchema.safeParse({
        type: 'shop:observed',
        action,
        actor,
        item: '단검',
        phase: 'handover',
      }).success,
    ).toBe(false)
  })

  it.each(['handover', 'broken'] as const)('repair는 phase %s를 받는다', (phase) => {
    expect(accepts({ type: 'shop:observed', action: 'repair', actor, item: '갑옷', phase })).toBe(
      true,
    )
  })

  it('repair에 phase가 없으면 거부한다', () => {
    expect(
      shopObservedEventSchema.safeParse({
        type: 'shop:observed',
        action: 'repair',
        actor,
        item: '갑옷',
      }).success,
    ).toBe(false)
  })

  it('미지 phase·미지 action·빈 item을 거부한다', () => {
    expect(
      accepts({ type: 'shop:observed', action: 'repair', actor, item: '갑옷', phase: 'done' }),
    ).toBe(false)
    expect(accepts({ type: 'shop:observed', action: 'list', actor, item: '단검' })).toBe(false)
    expect(accepts({ type: 'shop:observed', action: 'buy', actor, item: '' })).toBe(false)
  })

  it('actor는 occupantRef 형태다(null·누락·빈 이름·여분 필드 거부)', () => {
    expect(accepts({ type: 'shop:observed', action: 'buy', actor: null, item: '단검' })).toBe(false)
    expect(accepts({ type: 'shop:observed', action: 'buy', item: '단검' })).toBe(false)
    expect(
      accepts({
        type: 'shop:observed',
        action: 'buy',
        actor: { characterId: 'c1', name: '' },
        item: '단검',
      }),
    ).toBe(false)
    expect(
      accepts({
        type: 'shop:observed',
        action: 'buy',
        actor: { ...actor, kind: 'p' },
        item: '단검',
      }),
    ).toBe(false)
  })
})
