import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'
import { merchantActionSchema } from '../index.js'

/**
 * 몬스터 상점 명령(`item:merchant`) 계약 테스트(monster-shop-purchase 스펙 §3.4 D3, v34).
 *
 * 선택(list)·구입(buy)은 방 상점 item:shop과 별도 명령이다. merchant·target은 선택이고(비면 서버가 원문으로
 * 거부), 서수는 1..99이며 대응 이름이 있을 때만 받는다. list는 target·ordinal을 받되 서버가 무시한다.
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

const ACTIONS = ['list', 'buy'] as const

describe('clientCommandSchema (item:merchant)', () => {
  it('merchantActionSchema는 action 2종이다', () => {
    expect(merchantActionSchema.options).toEqual([...ACTIONS])
  })

  it.each(ACTIONS)('action %s를 인자 없이·모든 인자와 함께 받는다', (action) => {
    expect(accepts({ type: 'item:merchant', action })).toBe(true)
    expect(
      accepts({
        type: 'item:merchant',
        action,
        merchant: '문주',
        merchantOrdinal: 2,
        target: '단검',
        ordinal: 3,
        id: 'c1',
      }),
    ).toBe(true)
  })

  it('미지 action과 action 누락을 거부한다', () => {
    expect(accepts({ type: 'item:merchant', action: 'sell', merchant: '문주' })).toBe(false)
    expect(accepts({ type: 'item:merchant', merchant: '문주' })).toBe(false)
  })

  it.each(['merchant', 'target'] as const)('%s 길이 상한을 지킨다(빈 문자열 거부)', (field) => {
    const base = { type: 'item:merchant', action: 'buy' }
    expect(accepts({ ...base, [field]: 'a'.repeat(COMMAND_TARGET_MAX) })).toBe(true)
    expect(accepts({ ...base, [field]: 'a'.repeat(COMMAND_TARGET_MAX + 1) })).toBe(false)
    expect(accepts({ ...base, [field]: '' })).toBe(false)
  })

  it.each([
    ['merchantOrdinal', 'merchant'],
    ['ordinal', 'target'],
  ] as const)('%s는 1..99 정수만 받는다', (ordinalField, nameField) => {
    const base = { type: 'item:merchant', action: 'buy', [nameField]: '문주' }
    expect(accepts({ ...base, [ordinalField]: 1 })).toBe(true)
    expect(accepts({ ...base, [ordinalField]: COMMAND_ORDINAL_MAX })).toBe(true)
    expect(accepts({ ...base, [ordinalField]: 0 })).toBe(false)
    expect(accepts({ ...base, [ordinalField]: 100 })).toBe(false)
    expect(accepts({ ...base, [ordinalField]: 1.5 })).toBe(false)
  })

  it('merchant 없이 merchantOrdinal만 있으면 거부한다', () => {
    expect(accepts({ type: 'item:merchant', action: 'list', merchantOrdinal: 2 })).toBe(false)
    expect(
      accepts({ type: 'item:merchant', action: 'buy', merchantOrdinal: 2, target: '단검' }),
    ).toBe(false)
  })

  it('target 없이 ordinal만 있으면 거부한다(hasOrdinalOnlyWithTarget)', () => {
    expect(accepts({ type: 'item:merchant', action: 'buy', merchant: '문주', ordinal: 1 })).toBe(
      false,
    )
    expect(accepts({ type: 'item:merchant', action: 'list', ordinal: 1 })).toBe(false)
  })

  it('여분 필드를 거부한다', () => {
    expect(accepts({ type: 'item:merchant', action: 'list', extra: 1 })).toBe(false)
  })

  it('파싱 결과는 입력 필드를 그대로 싣는다', () => {
    const parsed = clientCommandSchema.parse({
      type: 'item:merchant',
      action: 'buy',
      merchant: '문주',
      merchantOrdinal: 2,
      target: '단검',
      ordinal: 3,
    })
    expect(parsed).toEqual({
      type: 'item:merchant',
      action: 'buy',
      merchant: '문주',
      merchantOrdinal: 2,
      target: '단검',
      ordinal: 3,
    })
  })
})
