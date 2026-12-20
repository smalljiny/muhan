// 은행 금화 명령(잔액·입금·출금, bank-command-wiring 스펙 §3.8 금화 부분)의 입력란 해석 — 인자 수 규칙,
// `모두`, 냥 형식 판정, atol 금액의 원문 로컬 거부를 단정한다. 원문은 legacy/muhan/src/bank.c다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { BANK_LOCAL_REJECT, interpretBankCommand } from './interpretBankCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

// Number.MAX_SAFE_INTEGER + 2 — 안전 정수 밖이다.
const UNSAFE_AMOUNT = '9007199254740993'

describe('interpretCommandLine — 은행 금화 동사', () => {
  it.each<[string, ClientCommand]>([
    // 잔액 — 인자를 버린다(bank.c balance는 인자를 보지 않는다).
    ['잔액', { type: 'item:bank', action: 'balance' }],
    ['아무거나 잔액', { type: 'item:bank', action: 'balance' }],
    ['100냥 2 잔액', { type: 'item:bank', action: 'balance' }],
    // 입금 — 인자 수가 1이 아니면 금액 없이 보내 서버가 "얼마를 입금하시려고요?"를 돌려준다.
    ['입금', { type: 'item:bank', action: 'deposit' }],
    ['100냥 200냥 입금', { type: 'item:bank', action: 'deposit' }],
    // 숫자만 오면 동사 서수가 되어 인자가 0개다(tokenize 규칙).
    ['100 입금', { type: 'item:bank', action: 'deposit' }],
    ['모두 입금', { type: 'item:bank', action: 'deposit', all: true }],
    ['100냥 입금', { type: 'item:bank', action: 'deposit', amount: 100 }],
    // atol은 앞 부호를 읽고 숫자 뒤 글자를 버린다. 인자에 붙은 서수는 보지 않는다.
    ['+7냥 입금', { type: 'item:bank', action: 'deposit', amount: 7 }],
    ['12abc냥 입금', { type: 'item:bank', action: 'deposit', amount: 12 }],
    ['100냥 3 입금', { type: 'item:bank', action: 'deposit', amount: 100 }],
    ['9007199254740991냥 입금', { type: 'item:bank', action: 'deposit', amount: 9007199254740991 }],
    // 출금 — 같은 규칙이다.
    ['출금', { type: 'item:bank', action: 'withdraw' }],
    ['100냥 200냥 출금', { type: 'item:bank', action: 'withdraw' }],
    ['모두 출금', { type: 'item:bank', action: 'withdraw', all: true }],
    ['50냥 출금', { type: 'item:bank', action: 'withdraw', amount: 50 }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each([
    // 냥 형식이 아니면(코드 포인트 2개 미만이거나 냥으로 끝나지 않으면) 사용법 문구다.
    ['냥 입금', '사용법 : 몇냥 입금'],
    ['abc 입금', '사용법 : 몇냥 입금'],
    ['모든 입금', '사용법 : 몇냥 입금'],
    ['냥 출금', '사용법 : 몇냥 출금'],
    ['abc 출금', '사용법 : 몇냥 출금'],
    // atol 값이 1 미만이면 음수 문구다.
    ['abc냥 입금', '돈의 단위는 음수가 될수 없습니다.'],
    ['-5냥 입금', '돈의 단위는 음수가 될수 없습니다.'],
    ['0냥 입금', '돈의 단위는 음수가 될수 없습니다.'],
    ['abc냥 출금', '돈의 단위는 음수가 될수 없습니다.'],
    ['-5냥 출금', '돈의 단위는 음수가 될수 없습니다.'],
    // 안전 정수를 넘으면 입금·출금이 각자 "그만큼" 문구다.
    [`${UNSAFE_AMOUNT}냥 입금`, '당신은 그만큼의 돈을 가지고 있지 않습니다.'],
    [`${UNSAFE_AMOUNT}냥 출금`, '당신은 그만큼의 돈을 저금해두지 않았습니다.'],
  ])('%j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('로컬 거부 문구는 bank.c 원문이다', () => {
    expect(BANK_LOCAL_REJECT).toStrictEqual({
      depositUsage: '사용법 : 몇냥 입금',
      withdrawUsage: '사용법 : 몇냥 출금',
      moneyNotPositive: '돈의 단위는 음수가 될수 없습니다.',
      depositTooMuch: '당신은 그만큼의 돈을 가지고 있지 않습니다.',
      withdrawTooMuch: '당신은 그만큼의 돈을 저금해두지 않았습니다.',
    })
  })

  it('interpretBankCommand는 오라클 함수 이름으로 action을 고른다', () => {
    expect(interpretBankCommand('bank', tokenizeCommandLine('잔액'))).toStrictEqual({
      kind: 'command',
      command: { type: 'item:bank', action: 'balance' },
    })
    expect(interpretBankCommand('withdraw', tokenizeCommandLine('1냥 출금'))).toStrictEqual({
      kind: 'command',
      command: { type: 'item:bank', action: 'withdraw', amount: 1 },
    })
  })

  it.each(['보관물', '칼 보관물', '받아', '칼 받아'])(
    '물품 동사 %j는 아직 passthrough다',
    (line) => {
      expect(interpretCommandLine(line)).toStrictEqual({ kind: 'passthrough' })
    },
  )
})
