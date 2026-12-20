// 은행 금화 명령(잔액·입금·출금)의 입력란 해석(bank-command-wiring 스펙 §3.8 금화 부분). 원문은
// legacy/muhan/src/bank.c다. 인자 수가 1이 아니면 금액 없이 보내 서버가 "얼마를 …" 원문을 돌려주고,
// 냥 형식·금액 오류는 원문으로 로컬 거부한다. 로컬 거부는 서버 RBANK 게이트를 건너뛴다(상점 P5와 같은 차이).
// 물품 동사(보관물·받아)는 물품 묶음(S14)이 더한다.

import { ALL_WORD, isMoneyWord, parseAtolAmount, truncateTarget } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 클라이언트에서 끝나는 거부의 bank.c 원문. */
export const BANK_LOCAL_REJECT = {
  depositUsage: '사용법 : 몇냥 입금',
  withdrawUsage: '사용법 : 몇냥 출금',
  moneyNotPositive: '돈의 단위는 음수가 될수 없습니다.',
  depositTooMuch: '당신은 그만큼의 돈을 가지고 있지 않습니다.',
  withdrawTooMuch: '당신은 그만큼의 돈을 저금해두지 않았습니다.',
} as const

type BankHandler = 'bank' | 'deposit' | 'withdraw'
type GoldMoveAction = 'deposit' | 'withdraw'

/** action별 사용법·상한 초과 문구. */
const GOLD_MOVE_REJECT: Readonly<Record<GoldMoveAction, { usage: string; tooMuch: string }>> = {
  deposit: { usage: BANK_LOCAL_REJECT.depositUsage, tooMuch: BANK_LOCAL_REJECT.depositTooMuch },
  withdraw: { usage: BANK_LOCAL_REJECT.withdrawUsage, tooMuch: BANK_LOCAL_REJECT.withdrawTooMuch },
}

/** 입금·출금 — 원본 판정 순서: 인자 수 → `모두` → 냥 형식 → atol < 1 → (상한, 여기서는 안전 정수). */
function interpretGoldMove(
  action: GoldMoveAction,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  const [first, ...rest] = parsed.args
  if (!first || rest.length > 0) return command({ type: 'item:bank', action })
  // 금화 버리기와 같이 와이어 상한으로 자른 뒤 본다. 인자에 붙은 서수는 보지 않는다.
  const word = truncateTarget(first.word)
  if (word === ALL_WORD) return command({ type: 'item:bank', action, all: true })
  const messages = GOLD_MOVE_REJECT[action]
  if (!isMoneyWord(word)) return reject(messages.usage)
  const amount = parseAtolAmount(word)
  if (amount < 1) return reject(BANK_LOCAL_REJECT.moneyNotPositive)
  if (amount > Number.MAX_SAFE_INTEGER) return reject(messages.tooMuch)
  return command({ type: 'item:bank', action, amount })
}

/** 은행 금화 동사의 인자를 와이어 명령 또는 원문 거부로 푼다. 잔액은 인자를 버린다. */
export function interpretBankCommand(
  handler: BankHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  if (handler === 'bank') return command({ type: 'item:bank', action: 'balance' })
  return interpretGoldMove(handler, parsed)
}
