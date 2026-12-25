import { describe, expect, it } from 'vitest'

import { isMoneyWord, parseAtolAmount, toArgNameForm } from './argForms'

// 인자 하나 → 이름 지목(절단 + 서수 규칙). 컨테이너 지목(interpretItemCommand)·주문 대상(interpretItemUseCommand)이
// 키 이름만 바꿔 공유한다.
describe('toArgNameForm', () => {
  it('서수 1은 생략한다', () => {
    expect(toArgNameForm({ word: '고블린', ordinal: 1 })).toEqual({ target: '고블린' })
  })

  it('범위 안 서수는 싣는다', () => {
    expect(toArgNameForm({ word: '고블린', ordinal: 3 })).toEqual({ target: '고블린', ordinal: 3 })
  })

  it('와이어 상한(32)으로 자른다', () => {
    expect(toArgNameForm({ word: '가'.repeat(40), ordinal: 1 })).toEqual({
      target: '가'.repeat(32),
    })
  })

  it.each([0, -1, 100])('범위 밖 서수 %i는 null이다', (ordinal) => {
    expect(toArgNameForm({ word: '고블린', ordinal })).toBeNull()
  })
})

// 냥 금액 인자 — 금화 버리기(interpretItemCommand)와 입금·출금(interpretBankCommand)이 공유한다.
describe('isMoneyWord', () => {
  it.each(['1냥', '100냥', 'abc냥', '냥냥'])('%j는 냥 형식이다', (word) => {
    expect(isMoneyWord(word)).toBe(true)
  })

  it.each(['냥', '', '100', '냥1'])('%j는 냥 형식이 아니다', (word) => {
    expect(isMoneyWord(word)).toBe(false)
  })
})

describe('parseAtolAmount', () => {
  it.each<[string, number]>([
    ['100냥', 100],
    ['+7냥', 7],
    ['-5냥', -5],
    [' \t12abc', 12],
    ['abc냥', 0],
    ['', 0],
  ])('%j → %d', (word, amount) => {
    expect(parseAtolAmount(word)).toBe(amount)
  })

  it('안전 정수 밖 숫자도 그대로 수로 읽는다(상한 판정은 호출자가 한다)', () => {
    expect(parseAtolAmount('9007199254740993냥')).toBeGreaterThan(Number.MAX_SAFE_INTEGER)
  })
})
