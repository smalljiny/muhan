import type { RoomNode } from 'shared'
import { hasFlag } from '../world/door.js'
import { RBANK } from '../world/roomFlags.js'

/**
 * 은행 금화 명령 3종(잔액·입금·출금)의 동기 판정 순서 — 오라클 bank.c `bank`(:102-126)·`deposit`
 * (:271-331)·`withdraw`(:333-387)를 명령별 순서 있는 규칙 배열로 옮긴다(bank-command-wiring 스펙 §3.6,
 * `shopGates.ts` 표 패턴).
 *
 * 순서가 곧 계약이다. 첫 거부에서 멈추고 원문 문구를 돌려준다. 각 거부는 앞선 규칙을 모두 통과한 입력에서만
 * 나온다.
 *
 * ## 범위
 * DB 없이 판정되는 것만 둔다(D3 동기 단계). 냥 형식·음수 금액은 클라이언트가 로컬로 거부하고(§3.8),
 * 은행 잔고 부족·상한 초과는 트랜잭션이 판정한다(`InsufficientFundsError`·`BankCapExceededError` → 핸들러가
 * 아래 문구로 옮긴다). 입금의 `all`은 금액이 그 시점 소지금이라 소지금 검사를 건너뛴다(bank.c:290-293).
 *
 * ## 순수성
 * 입력을 읽기만 하고 rng도 없다.
 */

/**
 * 은행 금화 명령 거부 문구 — 오라클 print 인자 원문(줄바꿈·띄어쓰기 포함, D15). 줄 번호는 bank.c다.
 * 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/bank.c`.
 */
export const BANK_MESSAGES = {
  notBank: '은행에서만 가능합니다.', // :113(잔액)·:283(입금)·:345(출금)
  depositHowMuch: '얼마를 입금하시려고요?', // :287
  depositNoGold: '당신은 그만큼의 돈을 가지고 있지 않습니다.', // :302 — 동기 표·조정기 InsufficientFundsError
  depositCap: '\n은행에는 3억이상 입금할 수 없습니다. 죄송합니다\n', // :315 — BankCapExceededError
  withdrawHowMuch: '얼마를 출금하시려고요?', // :349
  withdrawNoBalance: '당신은 그만큼의 돈을 저금해두지 않았습니다.', // :371 — 은행 CAS InsufficientFundsError
  /** 원문 없음 — 레인 포화·진행 중 작업의 포트 문구(D5·OQ9 권장값). */
  laneFull: '은행 일을 보고 있습니다. 잠시 후 다시 하세요.',
} as const

/** 금화 명령 action. */
export type BankGoldAction = 'balance' | 'deposit' | 'withdraw'

/** 판정 입력. 잔액은 금액 필드를 보지 않는다. */
export interface BankGoldGateInput {
  readonly action: BankGoldAction
  /** 행위자 현재 방 flags — RBANK만 읽는다. */
  readonly roomFlags: RoomNode['flags']
  /** 와이어 금액(1..MAX_SAFE_INTEGER). `all`과 함께 오지 않는다(스키마). */
  readonly amount?: number | undefined
  /** `모두`. */
  readonly all?: boolean | undefined
  /** 행위자 라이브 소지금 — 입금 소지금 검사만 읽는다. */
  readonly gold: number
}

/** 판정 결과. */
export type BankGateResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string }

type BankGoldGate = (input: BankGoldGateInput) => BankGateResult

const PASS: BankGateResult = { ok: true }

function reject(message: string): BankGateResult {
  return { ok: false, message }
}

/** RBANK — `!F_ISSET(ply_ptr->parent_rom, RBANK)`. */
function requireBankRoom(message: string): BankGoldGate {
  return (input) => (hasFlag(input.roomFlags, RBANK) ? PASS : reject(message))
}

/** 금액 형태 — 오라클 `cmnd->num != 2`. 와이어에서는 `amount`도 `all`도 없을 때다. */
function requireAmount(message: string): BankGoldGate {
  return (input) => (input.all === true || input.amount !== undefined ? PASS : reject(message))
}

/** 입금 소지금 — `amt > ply_ptr->gold`(:301). `all`은 금액이 곧 소지금이라 건너뛴다(:290-293). */
function requireCarriedGold(message: string): BankGoldGate {
  return (input) =>
    input.all !== true && input.amount !== undefined && input.amount > input.gold
      ? reject(message)
      : PASS
}

const M = BANK_MESSAGES

/** 명령별 순서 있는 규칙 배열. `Record<BankGoldAction, …>`라 action이 늘면 타입 검사가 누락을 잡는다. */
const BANK_GOLD_GATES: Readonly<Record<BankGoldAction, readonly BankGoldGate[]>> = {
  // bank :112-115
  balance: [requireBankRoom(M.notBank)],
  // deposit :282-303 — 상한(:314)은 트랜잭션이 판정한다.
  deposit: [
    requireBankRoom(M.notBank),
    requireAmount(M.depositHowMuch),
    requireCarriedGold(M.depositNoGold),
  ],
  // withdraw :344-350 — 잔고 부족(:370)은 트랜잭션이 판정한다.
  withdraw: [requireBankRoom(M.notBank), requireAmount(M.withdrawHowMuch)],
}

/** 금화 명령 동기 판정 — 규칙을 순서대로 평가해 첫 거부 문구를 돌려준다. 부수효과가 없다. */
export function checkBankGoldGates(input: BankGoldGateInput): BankGateResult {
  for (const gate of BANK_GOLD_GATES[input.action]) {
    const step = gate(input)
    if (!step.ok) return step
  }
  return PASS
}
