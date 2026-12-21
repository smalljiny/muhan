import { describe, it, expect } from 'vitest'
import {
  itemGiveObservedEventSchema,
  itemGivenEventSchema,
  itemReceivedEventSchema,
} from '../index.js'

/**
 * 줘 이벤트 스키마(item-give-command 스펙 §3.2). 세 이벤트는 물건·금화 공용이고 itemName과 amount 중
 * 정확히 하나가 null이 아니다. 물건(itemName)을 받는 쪽은 사람뿐이라 recipientKind 'creature'는 금화에만
 * 허용한다. giverName null(투명한 주는 사람)은 받는 사람 이벤트(item:received)에만 있다. 상태 이벤트라
 * correlationId 등 여분 필드는 거부한다.
 */

const ITEM = { itemName: '사과', amount: null }
const GOLD = { itemName: null, amount: 100 }

const GIVEN = { type: 'item:given', recipientName: '영희', recipientKind: 'player' } as const
const RECEIVED = { type: 'item:received', giverName: '철수' } as const
const OBSERVED = {
  type: 'item:giveObserved',
  giverName: '철수',
  recipientName: '영희',
  recipientKind: 'player',
} as const

const acceptsGiven = (value: unknown) => itemGivenEventSchema.safeParse(value).success
const acceptsReceived = (value: unknown) => itemReceivedEventSchema.safeParse(value).success
const acceptsObserved = (value: unknown) => itemGiveObservedEventSchema.safeParse(value).success

describe('itemGivenEventSchema', () => {
  it('사람에게 준 물건·금화를 받는다', () => {
    expect(itemGivenEventSchema.parse({ ...GIVEN, ...ITEM })).toEqual({ ...GIVEN, ...ITEM })
    expect(acceptsGiven({ ...GIVEN, ...GOLD })).toBe(true)
  })

  it('몬스터에게 준 금화를 받는다', () => {
    expect(acceptsGiven({ ...GIVEN, recipientKind: 'creature', ...GOLD })).toBe(true)
  })

  it('몬스터에게 준 물건을 거부한다', () => {
    expect(acceptsGiven({ ...GIVEN, recipientKind: 'creature', ...ITEM })).toBe(false)
  })

  it('itemName·amount 둘 다 있거나 둘 다 null이면 거부한다', () => {
    expect(acceptsGiven({ ...GIVEN, itemName: '사과', amount: 1 })).toBe(false)
    expect(acceptsGiven({ ...GIVEN, itemName: null, amount: null })).toBe(false)
  })

  it('빈 이름·금액 0·모르는 recipientKind를 거부한다', () => {
    expect(acceptsGiven({ ...GIVEN, ...ITEM, itemName: '' })).toBe(false)
    expect(acceptsGiven({ ...GIVEN, ...GOLD, amount: 0 })).toBe(false)
    expect(acceptsGiven({ ...GIVEN, ...ITEM, recipientName: '' })).toBe(false)
    expect(acceptsGiven({ ...GIVEN, ...ITEM, recipientKind: 'npc' })).toBe(false)
  })

  it('giverName null과 correlationId를 거부한다', () => {
    expect(acceptsGiven({ ...GIVEN, ...ITEM, giverName: null })).toBe(false)
    expect(acceptsGiven({ ...GIVEN, ...ITEM, correlationId: 'g1' })).toBe(false)
  })
})

describe('itemReceivedEventSchema', () => {
  it('보이는 주는 사람의 물건·금화를 받는다', () => {
    expect(itemReceivedEventSchema.parse({ ...RECEIVED, ...ITEM })).toEqual({
      ...RECEIVED,
      ...ITEM,
    })
    expect(acceptsReceived({ ...RECEIVED, ...GOLD })).toBe(true)
  })

  it('투명한 주는 사람(giverName null)을 받는다', () => {
    expect(acceptsReceived({ ...RECEIVED, giverName: null, ...ITEM })).toBe(true)
    expect(acceptsReceived({ ...RECEIVED, giverName: null, ...GOLD })).toBe(true)
  })

  it('itemName·amount 둘 다 있거나 둘 다 null이면 거부한다', () => {
    expect(acceptsReceived({ ...RECEIVED, itemName: '사과', amount: 1 })).toBe(false)
    expect(acceptsReceived({ ...RECEIVED, itemName: null, amount: null })).toBe(false)
  })

  it('빈 giverName·recipientKind·correlationId를 거부한다', () => {
    expect(acceptsReceived({ ...RECEIVED, ...ITEM, giverName: '' })).toBe(false)
    expect(acceptsReceived({ ...RECEIVED, ...ITEM, recipientKind: 'player' })).toBe(false)
    expect(acceptsReceived({ ...RECEIVED, ...ITEM, correlationId: 'g1' })).toBe(false)
  })
})

describe('itemGiveObservedEventSchema', () => {
  it('사람 사이 물건·금화와 몬스터에게 준 금화를 받는다', () => {
    expect(itemGiveObservedEventSchema.parse({ ...OBSERVED, ...ITEM })).toEqual({
      ...OBSERVED,
      ...ITEM,
    })
    expect(acceptsObserved({ ...OBSERVED, ...GOLD })).toBe(true)
    expect(acceptsObserved({ ...OBSERVED, recipientKind: 'creature', ...GOLD })).toBe(true)
  })

  it('몬스터에게 준 물건을 거부한다', () => {
    expect(acceptsObserved({ ...OBSERVED, recipientKind: 'creature', ...ITEM })).toBe(false)
  })

  it('giverName null을 거부한다', () => {
    expect(acceptsObserved({ ...OBSERVED, giverName: null, ...ITEM })).toBe(false)
  })

  it('itemName·amount 둘 다 있거나 둘 다 null이면 거부한다', () => {
    expect(acceptsObserved({ ...OBSERVED, itemName: '사과', amount: 1 })).toBe(false)
    expect(acceptsObserved({ ...OBSERVED, itemName: null, amount: null })).toBe(false)
  })

  it('빈 recipientName과 correlationId를 거부한다', () => {
    expect(acceptsObserved({ ...OBSERVED, ...ITEM, recipientName: '' })).toBe(false)
    expect(acceptsObserved({ ...OBSERVED, ...ITEM, correlationId: 'g1' })).toBe(false)
  })
})
