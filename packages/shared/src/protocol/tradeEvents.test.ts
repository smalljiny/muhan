import { describe, it, expect } from 'vitest'
import { itemTradedEventSchema, itemTradeObservedEventSchema } from './tradeEvents.js'

/** 교환 이벤트 스키마(item-trade-command Story 1, 스펙 §3.3) — 본인 결과와 방 관찰자 통지. */

const TRADED = { type: 'item:traded', traderName: '허준', itemName: '산삼', rewardName: '영약' }
const OBSERVED = {
  type: 'item:tradeObserved',
  actor: { characterId: 'c1', name: '철수' },
  traderName: '허준',
  itemName: '산삼',
}

const parsesTraded = (value: unknown) => itemTradedEventSchema.safeParse(value).success
const parsesObserved = (value: unknown) => itemTradeObservedEventSchema.safeParse(value).success

describe('itemTradedEventSchema — 본인 결과', () => {
  it.each(['영약', null])('rewardName %s를 받는다', (rewardName) => {
    const event = { ...TRADED, rewardName }
    expect(itemTradedEventSchema.parse(event)).toEqual(event)
  })

  it.each(['traderName', 'itemName', 'rewardName'])('빈 %s를 거부한다', (key) => {
    expect(parsesTraded({ ...TRADED, [key]: '' })).toBe(false)
  })

  it.each(['traderName', 'itemName', 'rewardName'])('%s가 없으면 거부한다', (key) => {
    expect(parsesTraded({ ...TRADED, [key]: undefined })).toBe(false)
  })

  it('여분 키를 거부한다(correlationId 포함)', () => {
    expect(parsesTraded({ ...TRADED, questnum: 5 })).toBe(false)
    expect(parsesTraded({ ...TRADED, correlationId: 't1' })).toBe(false)
  })
})

describe('itemTradeObservedEventSchema — 관찰자', () => {
  it('actor·traderName·itemName을 받는다', () => {
    expect(itemTradeObservedEventSchema.parse(OBSERVED)).toEqual(OBSERVED)
  })

  it.each(['traderName', 'itemName'])('빈 %s를 거부한다', (key) => {
    expect(parsesObserved({ ...OBSERVED, [key]: '' })).toBe(false)
  })

  it('actor는 occupantRef 형태다 — 누락·빈 이름·여분 키를 거부한다', () => {
    expect(parsesObserved({ ...OBSERVED, actor: undefined })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, actor: { name: '철수' } })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, actor: { characterId: 'c1', name: '' } })).toBe(false)
    expect(parsesObserved({ ...OBSERVED, actor: { ...OBSERVED.actor, kind: 'player' } })).toBe(
      false,
    )
  })

  it('여분 키를 거부한다 — 관찰자는 보상을 모른다', () => {
    expect(parsesObserved({ ...OBSERVED, rewardName: '영약' })).toBe(false)
  })
})
