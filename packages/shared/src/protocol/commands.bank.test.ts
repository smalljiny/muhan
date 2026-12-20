import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { bankCommandSchema } from './bankCommands.js'

/**
 * 은행 금화 명령(`item:bank`) 계약 테스트(bank-command-wiring 스펙 §3.2, D2, v42).
 *
 * - balance — 인자가 없다(strict). id는 상관 키(선택).
 * - deposit·withdraw — `amount`(정수 1..MAX_SAFE_INTEGER)와 `all: true` 중 최대 하나. 둘 다 없으면 스키마는
 *   통과시키고 서버가 "얼마를 입금하시려고요?"·"얼마를 출금하시려고요?"로 거부한다. 계좌 id는 싣지 않는다.
 * - list·store·retrieve는 아직 와이어에 없다(물품 묶음 S10에서 더한다).
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

const GOLD_MOVES = ['deposit', 'withdraw'] as const

describe('clientCommandSchema (item:bank balance)', () => {
  it('인자 없는 잔액 명령을 받는다(id 선택)', () => {
    expect(accepts({ type: 'item:bank', action: 'balance' })).toBe(true)
    expect(accepts({ type: 'item:bank', action: 'balance', id: 'b1' })).toBe(true)
  })

  it.each([
    ['amount', 10],
    ['all', true],
    ['target', '장검'],
  ] as const)('잔액 명령에 %s가 있으면 거부한다(strict)', (field, value) => {
    expect(accepts({ type: 'item:bank', action: 'balance', [field]: value })).toBe(false)
  })
})

describe.each(GOLD_MOVES)('clientCommandSchema (item:bank %s)', (action) => {
  it('amount만 있는 명령을 받는다(경계 1·MAX_SAFE_INTEGER 포함)', () => {
    expect(accepts({ type: 'item:bank', action, amount: 1 })).toBe(true)
    expect(accepts({ type: 'item:bank', action, amount: 500, id: 'd1' })).toBe(true)
    expect(accepts({ type: 'item:bank', action, amount: Number.MAX_SAFE_INTEGER })).toBe(true)
  })

  it('all: true만 있는 명령을 받는다', () => {
    expect(accepts({ type: 'item:bank', action, all: true })).toBe(true)
    expect(accepts({ type: 'item:bank', action, all: true, id: 'd2' })).toBe(true)
  })

  it('amount와 all이 모두 없어도 통과한다(서버가 원문으로 거부)', () => {
    expect(accepts({ type: 'item:bank', action })).toBe(true)
  })

  it('amount와 all이 함께 오면 거부한다', () => {
    expect(accepts({ type: 'item:bank', action, amount: 10, all: true })).toBe(false)
  })

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '10'])('amount %s를 거부한다', (amount) => {
    expect(accepts({ type: 'item:bank', action, amount })).toBe(false)
  })

  it('all: false를 거부한다', () => {
    expect(accepts({ type: 'item:bank', action, all: false })).toBe(false)
  })

  it('여분 필드(target·계좌 id)를 거부한다', () => {
    expect(accepts({ type: 'item:bank', action, amount: 10, target: '금화' })).toBe(false)
    expect(accepts({ type: 'item:bank', action, amount: 10, accountId: 'a1' })).toBe(false)
  })
})

describe('clientCommandSchema (item:bank 미지원 action)', () => {
  it.each(['list', 'store', 'retrieve', 'unknown'])('action %s를 거부한다', (action) => {
    expect(accepts({ type: 'item:bank', action })).toBe(false)
    expect(accepts({ type: 'item:bank', action, all: true })).toBe(false)
  })

  it('action이 없으면 거부한다', () => {
    expect(accepts({ type: 'item:bank' })).toBe(false)
  })
})

describe('bankCommandSchema', () => {
  it('clientCommandSchema와 같은 판정을 독립적으로 낸다', () => {
    expect(bankCommandSchema.safeParse({ type: 'item:bank', action: 'balance' }).success).toBe(true)
    expect(
      bankCommandSchema.safeParse({ type: 'item:bank', action: 'deposit', amount: 1, all: true })
        .success,
    ).toBe(false)
  })
})
