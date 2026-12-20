import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { bankCommandSchema } from './bankCommands.js'
import { COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'

/**
 * 은행 명령(`item:bank`) 계약 테스트(bank-command-wiring 스펙 §3.2, D2, v42).
 *
 * - balance — 인자가 없다(strict). id는 상관 키(선택).
 * - deposit·withdraw — `amount`(정수 1..MAX_SAFE_INTEGER)와 `all: true` 중 최대 하나. 둘 다 없으면 스키마는
 *   통과시키고 서버가 "얼마를 입금하시려고요?"·"얼마를 출금하시려고요?"로 거부한다. 계좌 id는 싣지 않는다.
 * - list — 인자가 없다(strict).
 * - store — `target` 또는 `all: true` 필수. `ordinal`(1..99)은 `target`이 있고 `all`이 없을 때만. `all`의
 *   `target`은 `모든X`의 X다.
 * - retrieve — `target` 없음도 통과(서버가 원문 거부). `ordinal`은 `target`이 있을 때만, `all` 형태는 store와 같다.
 * - `target` 상한은 COMMAND_TARGET_MAX(상점 지목 필드와 같다).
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

describe('clientCommandSchema (item:bank list)', () => {
  it('인자 없는 보관물 명령을 받는다(id 선택)', () => {
    expect(accepts({ type: 'item:bank', action: 'list' })).toBe(true)
    expect(accepts({ type: 'item:bank', action: 'list', id: 'l1' })).toBe(true)
  })

  it.each([
    ['target', '장검'],
    ['all', true],
    ['ordinal', 1],
    ['amount', 10],
  ] as const)('보관물 명령에 %s가 있으면 거부한다(strict)', (field, value) => {
    expect(accepts({ type: 'item:bank', action: 'list', [field]: value })).toBe(false)
  })
})

describe.each(['store', 'retrieve'] as const)(
  'clientCommandSchema (item:bank %s 공통)',
  (action) => {
    it('이름 지목을 받는다(서수 1·99 경계, 상한 길이 포함)', () => {
      expect(accepts({ type: 'item:bank', action, target: '장검' })).toBe(true)
      expect(accepts({ type: 'item:bank', action, target: '장검', ordinal: 1, id: 's1' })).toBe(
        true,
      )
      expect(
        accepts({ type: 'item:bank', action, target: '장검', ordinal: COMMAND_ORDINAL_MAX }),
      ).toBe(true)
      expect(accepts({ type: 'item:bank', action, target: 'a'.repeat(COMMAND_TARGET_MAX) })).toBe(
        true,
      )
    })

    it('all: true를 이름 필터와 함께 또는 홀로 받는다(모든X의 X)', () => {
      expect(accepts({ type: 'item:bank', action, all: true })).toBe(true)
      expect(accepts({ type: 'item:bank', action, all: true, target: '장검', id: 's2' })).toBe(true)
    })

    it('all과 ordinal이 함께 오면 거부한다', () => {
      expect(accepts({ type: 'item:bank', action, all: true, ordinal: 1 })).toBe(false)
      expect(accepts({ type: 'item:bank', action, all: true, target: '장검', ordinal: 2 })).toBe(
        false,
      )
    })

    it('target 없이 ordinal만 오면 거부한다', () => {
      expect(accepts({ type: 'item:bank', action, ordinal: 1 })).toBe(false)
    })

    it.each([0, COMMAND_ORDINAL_MAX + 1, 1.5, '1'])('ordinal %s를 거부한다', (ordinal) => {
      expect(accepts({ type: 'item:bank', action, target: '장검', ordinal })).toBe(false)
    })

    it('빈 target·상한 초과 target·all: false를 거부한다', () => {
      expect(accepts({ type: 'item:bank', action, target: '' })).toBe(false)
      expect(
        accepts({ type: 'item:bank', action, target: 'a'.repeat(COMMAND_TARGET_MAX + 1) }),
      ).toBe(false)
      expect(accepts({ type: 'item:bank', action, target: '장검', all: false })).toBe(false)
    })

    it('여분 필드(amount·계좌 id)를 거부한다', () => {
      expect(accepts({ type: 'item:bank', action, target: '장검', amount: 1 })).toBe(false)
      expect(accepts({ type: 'item:bank', action, target: '장검', accountId: 'a1' })).toBe(false)
    })
  },
)

describe('clientCommandSchema (item:bank store 대상 필수)', () => {
  it('target과 all이 모두 없으면 거부한다', () => {
    expect(accepts({ type: 'item:bank', action: 'store' })).toBe(false)
    expect(accepts({ type: 'item:bank', action: 'store', id: 's3' })).toBe(false)
  })
})

describe('clientCommandSchema (item:bank retrieve 대상 선택)', () => {
  it('target과 all이 모두 없어도 통과한다(서버가 원문으로 거부)', () => {
    expect(accepts({ type: 'item:bank', action: 'retrieve' })).toBe(true)
    expect(accepts({ type: 'item:bank', action: 'retrieve', id: 'r1' })).toBe(true)
  })
})

describe('clientCommandSchema (item:bank 미지원 action)', () => {
  it.each(['unknown', 'transfer'])('action %s를 거부한다', (action) => {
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
