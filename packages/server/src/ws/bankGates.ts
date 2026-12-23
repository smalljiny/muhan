import {
  canCarry,
  matchTarget,
  type CarrierState,
  type ObjectInstance,
  type RoomNode,
  type WeightNode,
} from 'shared'
import { BANK_SLOT_LIMIT, type RetrieveAllPlan, type StoreAllPlan } from '../bank/bankVault.js'
import { resolveUnwornObject } from '../items/carriedTargetResolver.js'
import { hasFlag } from '../world/door.js'
import { F_ISSET, OCONTN, OINVIS, PDINVI } from '../world/hexFlags.js'
import { RBANK } from '../world/roomFlags.js'

/**
 * 은행 금화 명령 3종(잔액·입금·출금)의 동기 판정 순서 — 오라클 bank.c `bank`(:102-126)·`deposit`
 * (:271-331)·`withdraw`(:333-387)를 명령별 순서 있는 규칙 배열로 옮긴다(bank-command-wiring 스펙 §3.6,
 * `shopGates.ts` 표 패턴). 보관물 목록·보관·받아는 파일 끝에 동기 단계와 적용 단계(계좌 로드 뒤) 판정을 따로 둔다.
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
 * 은행 명령 거부 문구 — 오라클 print 인자 원문(앞뒤 `\n`만 뺀다). 줄 번호는 bank.c다. 앞뒤 줄바꿈은 터미널의 줄
 * 나눔이라 웹에서는 뜻이 없다(상점 `SHOP_MESSAGES`와 같은 규칙). 띄어쓰기와 맞춤법은 원문 그대로 둔다.
 * 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/bank.c`.
 */
export const BANK_MESSAGES = {
  notBank: '은행에서만 가능합니다.', // :113(잔액)·:283(입금)·:345(출금)
  depositHowMuch: '얼마를 입금하시려고요?', // :287
  depositNoGold: '당신은 그만큼의 돈을 가지고 있지 않습니다.', // :302 — 동기 표·조정기 InsufficientFundsError
  depositCap: '은행에는 3억이상 입금할 수 없습니다. 죄송합니다', // :315 — BankCapExceededError
  withdrawHowMuch: '얼마를 출금하시려고요?', // :349
  withdrawNoBalance: '당신은 그만큼의 돈을 저금해두지 않았습니다.', // :371 — 은행 CAS InsufficientFundsError
  /** 원문 없음 — 레인 포화·진행 중 작업의 포트 문구(D5·OQ9 권장값). */
  laneFull: '은행 일을 보고 있습니다. 잠시 후 다시 하세요.',
  notCarried: '당신은 그런것을 갖고 있지 않습니다.', // :163 — 보관물 X 미착용 소지품 지목 실패
  vaultFull: '보관함 안에 더이상 넣을 수 없습니다.', // :168 — 보관 집합 ≥ BANK_SLOT_LIMIT
  storeContainer: '보따리 종류는 보관할 수 없습니다.', // :173 — OCONTN
  storeAllNothing: '당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다.', // :465 — `모두` 보관한 것 없음
  /** :470 — `모두` 보관의 실패 안내. 서버는 `bank:result{failed: true}`로 싣고 클라이언트가 성공 문구 앞에 그린다. */
  storeAllFull: '더이상 물건을 보관시킬 수 없습니다.',
  retrieveWhat: '은행으로부터 무엇을 받으시려고요?', // :219 — 받아 인자 없음
  retrieveNotFound: '그 안에 그런것은 없어요.', // :236 — 보관함 지목 실패
  retrieveCantCarry: '당신은 더이상 가질 수 없습니다.', // :242 — 개수 > 150
  retrieveAllNothing: '보관품이 아무것도 없습니다.', // :571 — `모두` 받아 대상 없음
  /** :576 — `모두` 받아 heavy 안내. 받은 것이 있으면 `bank:result{failed: true}`로 싣는다. */
  retrieveAllHeavy: '가지고 있는 물건이 너무 무거워 들 수가 없습니다.',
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

// ── 보관물 목록·보관(bank.c `bank_inv` :63-100, `input_bank` :128-187, `drop_all_bank` :389-482) ──────────

/** 보관물(인자 없음) 동기 판정 — RBANK만 본다(bank.c:72). */
export function checkBankListGates(input: {
  readonly roomFlags: RoomNode['flags']
}): BankGateResult {
  return hasFlag(input.roomFlags, RBANK) ? PASS : reject(M.notBank)
}

/** 보관 동기 판정 입력. */
export interface BankStoreGateInput {
  readonly roomFlags: RoomNode['flags']
  /** 보관할 물건 이름(`all`이면 `모든X`의 X). */
  readonly target?: string | undefined
  readonly ordinal?: number | undefined
  /** `모두`·`모든X`. */
  readonly all?: boolean | undefined
  /** 행위자 라이브 소지품(착용·미착용 혼재). */
  readonly inventory: readonly ObjectInstance[]
  /** 행위자 P-flag hex — 지목 OINVIS 게이트(PDINVI)에 쓴다. */
  readonly actorFlags: string
}

/** 보관 동기 판정 결과 — 단일 보관이면 지목한 물건(입력 원소 참조)을, `모두`면 `undefined`를 싣는다. */
export type BankStorePrepareResult =
  | { readonly ok: true; readonly object: ObjectInstance | undefined }
  | { readonly ok: false; readonly message: string }

/**
 * 보관 동기 판정 — RBANK(:138) → `모두`·`모든X`면 지목 없이 통과(:150-157) → 미착용 소지품 지목
 * (`find_obj(first_obj)`, :159-164). 계좌 로드 뒤에 보는 slot·OCONTN은 적용 단계(`checkBankStoreApply`)다.
 * 와이어 스키마가 store에 `target` 또는 `all`을 강제하므로 둘 다 없는 입력은 지목 실패로 떨어진다.
 */
export function checkBankStorePrepare(input: BankStoreGateInput): BankStorePrepareResult {
  if (!hasFlag(input.roomFlags, RBANK)) return { ok: false, message: M.notBank }
  if (input.all === true) return { ok: true, object: undefined }
  const pair =
    input.target === undefined
      ? undefined
      : resolveUnwornObject(input.inventory, input.target, input.actorFlags, input.ordinal ?? 1)
  return pair === undefined
    ? { ok: false, message: M.notCarried }
    : { ok: true, object: pair.instance }
}

/**
 * 단일 보관 적용 판정 — 보관 집합 길이 ≥ 200(:167) → OCONTN(:172, 물건 인스턴스 flags 직접 판정) 순서다.
 * 가득 찬 보관함에 보따리를 넣으면 slot 문구가 먼저다.
 */
export function checkBankStoreApply(input: {
  readonly vaultSize: number
  readonly object: ObjectInstance
}): BankGateResult {
  if (input.vaultSize >= BANK_SLOT_LIMIT) return reject(M.vaultFull)
  if (F_ISSET(input.object.flags, OCONTN)) return reject(M.storeContainer)
  return PASS
}

/**
 * `모두` 보관 결과 판정 — 보관한 것이 없으면 실패가 있었어도 "아무것도 갖고 있지 않습니다."다. 오라클은
 * 성공한 물건(`last_obj`)이 없으면 full 안내 없이 이 문구로 끝난다(bank.c:462-466). 실패가 섞인 성공은 통과이고
 * 핸들러가 결과에 `failed: true`를 싣는다(:469-470).
 */
export function checkBankStoreAllApply(plan: StoreAllPlan): BankGateResult {
  return plan.stored.length === 0 ? reject(M.storeAllNothing) : PASS
}

// ── 받아(bank.c `output_bank` :190-269, `get_all_bank` :484-588) ────────────────────────────────────────

/**
 * 받아 동기 판정 — RBANK(:201) → 인자 없음(:218, `모두`·`모든X`가 아니고 이름도 없음). 오라클은 이 사이에
 * 보관함을 읽지만 문구가 없어 순서에 영향이 없다.
 */
export function checkBankRetrievePrepare(input: {
  readonly roomFlags: RoomNode['flags']
  readonly target?: string | undefined
  readonly all?: boolean | undefined
}): BankGateResult {
  if (!hasFlag(input.roomFlags, RBANK)) return reject(M.notBank)
  if (input.all !== true && input.target === undefined) return reject(M.retrieveWhat)
  return PASS
}

/** 받아 단일 적용 판정 입력. */
export interface BankRetrieveApplyInput {
  /** 보관함 순서의 보관 집합(`loadBankVault`의 `items`). */
  readonly vault: readonly ObjectInstance[]
  readonly target: string
  readonly ordinal?: number | undefined
  /** 행위자 P-flag hex — 지목 OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 받기 전 소지 상태 — 호출부가 `carryState(live, flags)`로 만든다. 개수만 본다. */
  readonly carrier: CarrierState
}

/** 받아 단일 적용 판정 결과 — 지목한 보관 물건(입력 원소 참조)을 싣는다. */
export type BankRetrieveApplyResult =
  | { readonly ok: true; readonly object: ObjectInstance }
  | { readonly ok: false; readonly message: string }

/** 무게 0 노드 — 개수만 볼 때 `canCarry`의 무게 항을 늘리지 않는다(꺼내기 `take.ts`와 같은 방식). */
const WEIGHTLESS_NODE: WeightNode = { weight: 0, weightless: false, contents: [] }

/**
 * 받아 단일 적용 판정 — 보관함 지목(:233-238) → 개수 > 150(:240-244) 순서다.
 *
 * - 지목은 오라클 `find_obj`(object.c:134) 그대로다 — 이름·서수, OINVIS는 PDINVI 관찰자만 후보이고 가시성 게이트를
 *   매칭 **앞**에 걸어 서수 슬롯을 쓰지 않는다(꺼내기 `items/take.ts`와 같은 규칙). OHIDDN·OSCENE은 가리지 않는다.
 * - 무게는 보지 않는다(D16). 보관함 object는 `read_obj`가 `parent_rom = 0`으로 읽어 `&& cnt_ptr->parent_rom`이
 *   늘 거짓이다(files1.c:386). 개수는 `canCarry`의 무게 항을 0으로 만들어 150 상한(strict `>`)만 본다.
 */
export function checkBankRetrieveApply(input: BankRetrieveApplyInput): BankRetrieveApplyResult {
  const seesInvisible = F_ISSET(input.observerFlags, PDINVI)
  const visible = input.vault.filter((o) => seesInvisible || !F_ISSET(o.flags, OINVIS))
  const object = matchTarget(visible, input.target, input.ordinal ?? 1)
  if (object === undefined) return { ok: false, message: M.retrieveNotFound }
  if (!canCarry({ ...input.carrier, weightCarried: 0 }, WEIGHTLESS_NODE, 'get')) {
    return { ok: false, message: M.retrieveCantCarry }
  }
  return { ok: true, object }
}

/** `모두` 받아 결과 판정 — 적용·거부·무문구 종료. */
export type BankRetrieveAllGateResult =
  | { readonly kind: 'apply' }
  | { readonly kind: 'reject'; readonly message: string }
  | { readonly kind: 'silent' }

/**
 * `모두` 받아 결과 판정(bank.c:566-580, 위에서부터):
 *  - 대상이 없다(`found == 0`) → "보관품이 아무것도 없습니다."
 *  - 받은 물건도 금화도 없고 heavy가 있다 → heavy 안내. 오라클은 `heavy == found`면 여기서 끝나고, 아니면(건너뛴
 *    물건이 섞임) 받은 이름이 없어(`!strlen(str)`) 끝난다 — 보이는 것은 같다.
 *  - 받은 물건도 금화도 heavy도 없다(전부 OEVENT 등으로 건너뜀) → 아무 문구 없이 끝난다.
 *  - 그 밖 → 적용. heavy가 섞이면 핸들러가 결과에 `failed: true`를 싣는다.
 */
export function checkBankRetrieveAllApply(plan: RetrieveAllPlan): BankRetrieveAllGateResult {
  if (plan.found === 0) return { kind: 'reject', message: M.retrieveAllNothing }
  if (plan.taken.length > 0 || plan.money.length > 0) return { kind: 'apply' }
  if (plan.heavy.length > 0) return { kind: 'reject', message: M.retrieveAllHeavy }
  return { kind: 'silent' }
}
