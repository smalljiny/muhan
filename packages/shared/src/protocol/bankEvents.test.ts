import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import { bankResultEventSchema, MAX_BANK_GOLD } from '../index.js'

/**
 * 은행 금화 결과 이벤트(`bank:result`) 와이어 계약 테스트(bank-command-wiring 스펙 §3.2, D2·D14, v42).
 *
 * - balance — 잔고(bankGold)만 싣는다.
 * - deposit·withdraw — 옮긴 금액(amount)과 처리 뒤 잔고(bankGold). `모두`가 0냥이면 amount 0 성공(D14).
 * - bankGold는 0..MAX_BANK_GOLD 정수다. 상태 이벤트라 correlationId 등 여분 필드는 거부한다.
 */
function accepts(event: Record<string, unknown>): boolean {
  return serverEventSchema.safeParse(event).success
}

describe('serverEventSchema (bank:result balance)', () => {
  it('잔고를 받는다(0·상한 경계 포함)', () => {
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 0 })).toBe(true)
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 1234 })).toBe(true)
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: MAX_BANK_GOLD })).toBe(true)
  })

  it('잔고 범위 밖·소수·누락과 여분 필드를 거부한다', () => {
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: -1 })).toBe(false)
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: MAX_BANK_GOLD + 1 })).toBe(
      false,
    )
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 1.5 })).toBe(false)
    expect(accepts({ type: 'bank:result', action: 'balance' })).toBe(false)
    expect(accepts({ type: 'bank:result', action: 'balance', bankGold: 1, amount: 1 })).toBe(false)
    expect(
      accepts({ type: 'bank:result', action: 'balance', bankGold: 1, correlationId: 'x' }),
    ).toBe(false)
  })
})

describe.each(['deposit', 'withdraw'] as const)('serverEventSchema (bank:result %s)', (action) => {
  it('금액과 잔고를 받는다(amount 0 허용, D14)', () => {
    expect(accepts({ type: 'bank:result', action, amount: 100, bankGold: 500 })).toBe(true)
    expect(accepts({ type: 'bank:result', action, amount: 0, bankGold: 0 })).toBe(true)
    expect(accepts({ type: 'bank:result', action, amount: 1, bankGold: MAX_BANK_GOLD })).toBe(true)
  })

  it('음수·소수 금액, 범위 밖 잔고, 누락과 여분 필드를 거부한다', () => {
    expect(accepts({ type: 'bank:result', action, amount: -1, bankGold: 0 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1.5, bankGold: 0 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1, bankGold: -1 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1, bankGold: MAX_BANK_GOLD + 1 })).toBe(
      false,
    )
    expect(accepts({ type: 'bank:result', action, bankGold: 0 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1 })).toBe(false)
    expect(accepts({ type: 'bank:result', action, amount: 1, bankGold: 0, all: true })).toBe(false)
  })
})

describe('serverEventSchema (bank:result 미지원 action)', () => {
  it.each(['store', 'retrieve', 'list', 'unknown'])('action %s를 거부한다', (action) => {
    expect(accepts({ type: 'bank:result', action, bankGold: 0 })).toBe(false)
  })

  it('bankResultEventSchema를 배럴로 노출한다', () => {
    expect(
      bankResultEventSchema.safeParse({ type: 'bank:result', action: 'balance', bankGold: 0 })
        .success,
    ).toBe(true)
  })
})
