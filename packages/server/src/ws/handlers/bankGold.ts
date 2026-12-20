import type { BankAccount, BankCommand, ServerEvent } from 'shared'
import {
  BankOperationInProgressError,
  CharacterNotLiveError,
} from '../../bank/bankGoldCoordinator.js'
import { BankLaneFullError } from '../../bank/bankLane.js'
import { BankCapExceededError, InsufficientFundsError } from '../../bank/bankTransactionService.js'
import type { BankHandlerDeps } from '../bankDeps.js'
import { BANK_MESSAGES, checkBankGoldGates } from '../bankGates.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 은행 금화 명령(잔액·입금·출금)의 동기 판정과 비동기 흐름(bank-command-wiring 스펙 §3.3·§3.4, D3·D6·D14).
 *
 * ## 두 단계
 * - 동기 단계(`prepareBankGold`): 라이브·방 해석 → 판정 표(`checkBankGoldGates`). 거부면 `error{rule_rejected}`를
 *   돌려주고 아무것도 바꾸지 않는다. 통과하면 레인에 넣을 비동기 작업(`run`)을 돌려준다.
 * - 비동기 단계(`run`): 계좌 조회·보장 → 금액 확정 → 조정기 입출금 → 정착. 결과와 거부는 정착 시점에
 *   `sendToCharacter`로 본인에게만 보낸다. 정착 때 라이브가 없으면(세션 종료) 아무것도 보내지 않는다 — 금화는
 *   조정기가 보류 스냅샷으로 처리한다.
 *
 * ## 계좌
 * 잔액은 `findByOwner`만 쓴다(없으면 0, 만들지 않는다 — bank.c:116-122). 입금·출금은 `ensureForOwner`로 먼저
 * 보장한다(D6). `모두`인데 옮길 금화가 0이면 트랜잭션 없이 0냥 결과를 낸다(D14 — 조정기는 양의 정수만 받는다).
 *
 * ## 은신·관찰
 * 오라클 bank.c에는 은신 해제도 방 통지도 없다(D17). 이 모듈은 라이브 엔트리를 읽기만 하고 방 송신기를 쓰지 않는다.
 */

/** 금화 명령 — 와이어 `item:bank`의 금화 action. */
export type BankGoldCommand = Extract<BankCommand, { action: 'balance' | 'deposit' | 'withdraw' }>

/** 동기 단계 결과 — 거부 이벤트이거나 레인에 넣을 비동기 작업. */
export type BankPrepared =
  | { readonly ok: false; readonly error: ServerEvent }
  | { readonly ok: true; readonly run: () => Promise<void> }

/** 원문이 없는 예상 밖 실패의 본인 안내 문구. */
export const BANK_INTERNAL_MESSAGE = '은행 일을 처리할 수 없습니다'

const M = BANK_MESSAGES

/** 비동기 단계가 함께 쓰는 명령 장면. */
interface GoldScene {
  readonly deps: BankHandlerDeps
  readonly command: BankGoldCommand
  readonly characterId: string
}

type MoveCommand = Extract<BankGoldCommand, { action: 'deposit' | 'withdraw' }>

/** 동기 단계 — 라이브·방 해석과 판정 표. 통과하면 비동기 작업을 돌려준다. 부수효과가 없다. */
export function prepareBankGold(
  deps: BankHandlerDeps,
  command: BankGoldCommand,
  characterId: string,
): BankPrepared {
  const scope = resolveLiveScope(deps, characterId, command.id)
  if (!scope.ok) return { ok: false, error: scope.error }
  const move = command.action === 'balance' ? undefined : command
  const gate = checkBankGoldGates({
    action: command.action,
    roomFlags: scope.room.flags,
    amount: move?.amount,
    all: move?.all,
    gold: scope.live.character.gold,
  })
  if (!gate.ok) return { ok: false, error: ruleRejected(gate.message, command.id) }
  const scene: GoldScene = { deps, command, characterId }
  return { ok: true, run: () => runGold(scene) }
}

/** 비동기 단계 — 흐름을 돌리고, 결과든 오류 대응이든 정착 시점에 본인에게 보낸다. */
async function runGold(scene: GoldScene): Promise<void> {
  let events: readonly ServerEvent[]
  try {
    events = await runFlow(scene)
  } catch (err) {
    events = replyToError(scene, err)
  }
  deliver(scene, events)
}

/** action별 흐름. */
function runFlow(scene: GoldScene): Promise<readonly ServerEvent[]> {
  const { command } = scene
  if (command.action === 'balance') return runBalance(scene)
  return runMove(scene, command)
}

/** 정착 — 라이브가 없으면(세션 종료) 보내지 않는다. */
function deliver(scene: GoldScene, events: readonly ServerEvent[]): void {
  if (scene.deps.liveRegistry.get(scene.characterId) === undefined) return
  for (const event of events) scene.deps.sendToCharacter(scene.characterId, event)
}

/** 잔액 — 계좌가 없으면 0냥이고 만들지 않는다. */
async function runBalance(scene: GoldScene): Promise<readonly ServerEvent[]> {
  const account = await scene.deps.bankAccounts.findByOwner(scene.characterId)
  return [{ type: 'bank:result', action: 'balance', bankGold: account?.gold ?? 0 }]
}

/** 입금·출금 — 계좌 보장 → 금액 확정 → (0냥이면 트랜잭션 없이) 조정기 → 스탯·결과. */
async function runMove(scene: GoldScene, command: MoveCommand): Promise<readonly ServerEvent[]> {
  const { deps, characterId } = scene
  const { account } = await deps.bankAccounts.ensureForOwner(characterId, deps.newBankAccountId())
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return []
  const amount = resolveAmount(command, account, live.character.gold)
  if (amount === 0) {
    return [{ type: 'bank:result', action: command.action, amount: 0, bankGold: account.gold }]
  }
  // 조정기의 동기 throw도 이 async 함수의 reject가 되어 오류 대응 표로 간다.
  const { bankGold } =
    command.action === 'deposit'
      ? await deps.coordinator.deposit(characterId, account._id, amount)
      : await deps.coordinator.withdraw(characterId, account._id, amount)
  return [...statsOf(scene), { type: 'bank:result', action: command.action, amount, bankGold }]
}

/**
 * 옮길 금액 — `모두`면 입금은 그 시점 라이브 소지금, 출금은 계좌 잔고다(bank.c:290-293·:357). 판정 표가 금액 없는
 * 입력을 막으므로 `amount` 부재는 조립 오류다(내부 오류로 간다).
 */
function resolveAmount(command: MoveCommand, account: BankAccount, carried: number): number {
  if (command.all === true) return command.action === 'deposit' ? carried : account.gold
  if (command.amount === undefined)
    throw new Error('은행 금액이 없습니다 — 판정 표를 통과할 수 없는 입력')
  return command.amount
}

/** 현재 라이브 금화의 `character:stats`. 라이브가 없으면 비운다. */
function statsOf(scene: GoldScene): ServerEvent[] {
  const live = scene.deps.liveRegistry.get(scene.characterId)
  if (live === undefined) return []
  return [characterStatsEvent(live.character, scene.deps.now())]
}

function reject(scene: GoldScene, message: string): ServerEvent {
  return ruleRejected(message, scene.command.id)
}

// ── 오류 대응 ────────────────────────────────────────────────────────────────

type ErrorClass = abstract new (...args: never[]) => Error

/** 오류 클래스 → 본인 이벤트. 위에서부터 `instanceof`로 첫 일치를 쓴다 — 순서가 곧 계약이다. */
const BANK_ERROR_REPLIES: readonly (readonly [
  ErrorClass,
  (scene: GoldScene) => readonly ServerEvent[],
])[] = [
  // 세션 종료 — 조용히 끝난다.
  [CharacterNotLiveError, () => []],
  // 상한 초과 — 조정기가 예약분을 환불했으므로 환불 뒤 금화를 함께 알린다(bank.c:315).
  [BankCapExceededError, (scene) => [...statsOf(scene), reject(scene, M.depositCap)]],
  // 입금은 조정기 라이브 판정(bank.c:302), 출금은 은행 CAS 매칭 0(bank.c:371).
  [
    InsufficientFundsError,
    (scene) => [
      reject(scene, scene.command.action === 'deposit' ? M.depositNoGold : M.withdrawNoBalance),
    ],
  ],
  // 둘 다 정상 흐름에서는 나오지 않는다 — fence 중복은 레인이 막고, 레인 포화는 submit이 동기로 거부한다.
  // 방어적으로 포트 문구(D5)에 대응시킨다.
  [BankOperationInProgressError, (scene) => [reject(scene, M.laneFull)]],
  [BankLaneFullError, (scene) => [reject(scene, M.laneFull)]],
]

/**
 * 비동기 단계 오류를 본인 이벤트로 옮긴다. 표에 없는 오류(`BankCommitUnknownError`·`SaveEngineShuttingDownError`
 * 포함)는 error 로그를 남기고 `error{internal}`로 답한다.
 */
function replyToError(scene: GoldScene, err: unknown): readonly ServerEvent[] {
  for (const [errorClass, reply] of BANK_ERROR_REPLIES) {
    if (err instanceof errorClass) return reply(scene)
  }
  safeLogError(scene.deps.logger)(
    { err, characterId: scene.characterId, action: scene.command.action },
    '은행 금화 명령이 예상 밖 오류로 끝났다',
  )
  return [makeErrorEvent('internal', BANK_INTERNAL_MESSAGE, scene.command.id)]
}
