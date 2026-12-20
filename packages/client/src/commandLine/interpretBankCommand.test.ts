// 은행 금화 명령(잔액·입금·출금, bank-command-wiring 스펙 §3.8 금화 부분)의 입력란 해석 — 인자 수 규칙,
// `모두`, 냥 형식 판정, atol 금액의 원문 로컬 거부를 단정한다. 원문은 legacy/muhan/src/bank.c다.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import {
  BANK_LOCAL_REJECT,
  BANK_VAULT_LOCAL_REJECT,
  interpretBankCommand,
} from './interpretBankCommand.js'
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
})

describe('interpretCommandLine — 은행 물품 동사(보관물·받아)', () => {
  it.each<[string, ClientCommand]>([
    // 보관물 — 인자가 없으면 목록(bank.c bank_inv cmnd->num < 2)이다.
    ['보관물', { type: 'item:bank', action: 'list' }],
    // `모두`·`모든X`는 drop_all_bank — 서수를 버린다. `모든`·`모든모두`는 필터 없는 전체다.
    ['모두 보관물', { type: 'item:bank', action: 'store', all: true }],
    ['모든 보관물', { type: 'item:bank', action: 'store', all: true }],
    ['모든모두 보관물', { type: 'item:bank', action: 'store', all: true }],
    ['모든칼 보관물', { type: 'item:bank', action: 'store', all: true, target: '칼' }],
    ['모든칼 3 보관물', { type: 'item:bank', action: 'store', all: true, target: '칼' }],
    // 이름 지목 — 서수 1은 생략하고 둘째 이후 인자는 버린다.
    ['칼 보관물', { type: 'item:bank', action: 'store', target: '칼' }],
    ['칼 1 보관물', { type: 'item:bank', action: 'store', target: '칼' }],
    ['칼 2 보관물', { type: 'item:bank', action: 'store', target: '칼', ordinal: 2 }],
    ['칼 2 방패 보관물', { type: 'item:bank', action: 'store', target: '칼', ordinal: 2 }],
    // 받아 — 인자가 없으면 target 없이 보내 서버가 "은행으로부터 무엇을 받으시려고요?"를 돌려준다.
    ['받아', { type: 'item:bank', action: 'retrieve' }],
    ['모두 받아', { type: 'item:bank', action: 'retrieve', all: true }],
    ['모든 받아', { type: 'item:bank', action: 'retrieve', all: true }],
    ['모든칼 받아', { type: 'item:bank', action: 'retrieve', all: true, target: '칼' }],
    ['칼 받아', { type: 'item:bank', action: 'retrieve', target: '칼' }],
    ['칼 2 받아', { type: 'item:bank', action: 'retrieve', target: '칼', ordinal: 2 }],
    ['칼 99 받아', { type: 'item:bank', action: 'retrieve', target: '칼', ordinal: 99 }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('이름은 와이어 상한(32자)으로 자른다', () => {
    const long = '가'.repeat(40)
    expect(interpretCommandLine(`${long} 보관물`)).toStrictEqual({
      kind: 'command',
      command: { type: 'item:bank', action: 'store', target: '가'.repeat(32) },
    })
  })

  it.each([
    // 와이어 서수 범위(1~99) 밖은 보내지 않고 지목 실패 원문으로 끝낸다(bank.c:163·236).
    ['칼 0 보관물', '당신은 그런것을 갖고 있지 않습니다.'],
    ['칼 100 보관물', '당신은 그런것을 갖고 있지 않습니다.'],
    ['칼 -1 보관물', '당신은 그런것을 갖고 있지 않습니다.'],
    ['칼 0 받아', '그 안에 그런것은 없어요.'],
    ['칼 100 받아', '그 안에 그런것은 없어요.'],
  ])('%j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('물품 로컬 거부 문구는 bank.c 원문이다', () => {
    expect(BANK_VAULT_LOCAL_REJECT).toStrictEqual({
      storeNotCarried: '당신은 그런것을 갖고 있지 않습니다.',
      retrieveNotFound: '그 안에 그런것은 없어요.',
    })
  })

  it('interpretBankCommand는 bank_inv·output_bank를 보관물·받아로 푼다', () => {
    expect(interpretBankCommand('bank_inv', tokenizeCommandLine('보관물'))).toStrictEqual({
      kind: 'command',
      command: { type: 'item:bank', action: 'list' },
    })
    expect(interpretBankCommand('output_bank', tokenizeCommandLine('칼 받아'))).toStrictEqual({
      kind: 'command',
      command: { type: 'item:bank', action: 'retrieve', target: '칼' },
    })
  })
})
