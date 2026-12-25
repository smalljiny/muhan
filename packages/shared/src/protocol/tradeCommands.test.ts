import { describe, it, expect } from 'vitest'
import { itemTradeCommandSchema } from './tradeCommands.js'

/** 교환 명령 스키마(item-trade-command Story 1, 스펙 §3.3) — 아이템·몬스터 두 지목의 길이·서수·strict 규칙. */

const BASE = { type: 'item:trade', target: '산삼', trader: '허준' }
const parses = (value: unknown) => itemTradeCommandSchema.safeParse(value).success

describe('itemTradeCommandSchema — 교환 명령', () => {
  it('target·trader만 있는 명령을 받아 같은 값으로 돌려준다', () => {
    expect(itemTradeCommandSchema.parse(BASE)).toEqual(BASE)
  })

  it('상관 키 id를 선택으로 받는다', () => {
    expect(parses({ ...BASE, id: 't1' })).toBe(true)
  })

  it.each(['target', 'trader'])('%s가 없거나 null이면 거부한다', (key) => {
    expect(parses({ ...BASE, [key]: undefined })).toBe(false)
    expect(parses({ ...BASE, [key]: null })).toBe(false)
  })

  it.each(['target', 'trader'])('%s는 1..32자다', (key) => {
    expect(parses({ ...BASE, [key]: '' })).toBe(false)
    expect(parses({ ...BASE, [key]: '가' })).toBe(true)
    expect(parses({ ...BASE, [key]: '가'.repeat(32) })).toBe(true)
    expect(parses({ ...BASE, [key]: '가'.repeat(33) })).toBe(false)
  })

  it.each(['ordinal', 'traderOrdinal'])('%s는 1..99 정수다', (key) => {
    expect(parses({ ...BASE, [key]: 1 })).toBe(true)
    expect(parses({ ...BASE, [key]: 99 })).toBe(true)
    expect(parses({ ...BASE, [key]: 0 })).toBe(false)
    expect(parses({ ...BASE, [key]: 100 })).toBe(false)
    expect(parses({ ...BASE, [key]: 1.5 })).toBe(false)
  })

  it.each(['objectId', 'recipient', 'amount'])('여분 키 %s를 거부한다(strict)', (key) => {
    expect(parses({ ...BASE, [key]: 'x' })).toBe(false)
  })
})
