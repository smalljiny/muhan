import type { ClientCommand } from 'shared'
import { BankLaneFullError, type BankLaneTask } from '../../bank/bankLane.js'
import type { ActorContext } from '../actorContext.js'
import type { BankHandlerDeps } from '../bankDeps.js'
import { BANK_MESSAGES } from '../bankGates.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import { BANK_INTERNAL_MESSAGE, prepareBankGold, type BankPrepared } from './bankGold.js'
import { prepareBankVault } from './bankVaultFlow.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * item:bank 핸들러 — 은행 명령을 캐릭터별 직렬 레인에 잇는다(bank-command-wiring 스펙 §3.3, D3·D4·D5).
 *
 * ## 동기 단계와 레인
 * - 레인이 비어 있으면 동기 단계(판정)를 그 자리에서 돌린다. 거부는 반환값 `error{rule_rejected}`이고 레인에 넣지
 *   않는다. 통과하면 비동기 작업을 레인에 넣고 `undefined`를 돌려준다 — 결과는 정착 시점 `sendToCharacter`다.
 * - 레인이 바쁘면 **동기 단계째로** 대기열에 넣는다. 차례가 오면 그때 상태로 다시 판정하고, 거부도
 *   `sendToCharacter`로 보낸다(오라클은 명령을 하나씩 처리한다). 차례가 왔을 때 라이브가 없으면(세션 종료)
 *   아무것도 하지 않는다.
 * - 대기열이 차면 포트 문구를 동기로 돌려준다(`BankLaneFullError`, D5).
 *
 * 금화 action(잔액·입금·출금)은 `bankGold.ts`, 보관물 action(list·store)은 `bankVaultFlow.ts`가 동기 단계와
 * 비동기 작업을 만든다. 받아(retrieve)는 S13이 연결하기 전까지 레인과 무관하게 `error{unknown_type, correlationId}`를
 * 동기로 돌려준다(라우터가 미등록 type에 쓰는 코드와 같다). 은신을 풀지 않는다(D17).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, 상점 선례) — 시그니처는 라우터 `CommandHandler`와 구조적으로 맞는다.
 */

type BankCommand = Extract<ClientCommand, { type: 'item:bank' }>
type UnwiredCommand = Extract<BankCommand, { action: 'retrieve' }>
type WiredCommand = Exclude<BankCommand, UnwiredCommand>

/** 아직 서버에 연결하지 않은 물품 action인지(S13이 retrieve를 걷어 낸다). */
function isUnwiredItemCommand(command: BankCommand): command is UnwiredCommand {
  return command.action === 'retrieve'
}

/** action별 동기 단계. */
function prepare(deps: BankHandlerDeps, command: WiredCommand, characterId: string): BankPrepared {
  switch (command.action) {
    case 'balance':
    case 'deposit':
    case 'withdraw':
      return prepareBankGold(deps, command, characterId)
    case 'list':
    case 'store':
      return prepareBankVault(deps, command, characterId)
  }
}

/** 레인에 넣는다. 대기열이 차면 포트 문구를 돌려준다. 그 밖의 오류는 조립 오류라 그대로 던진다. */
function submit(
  deps: BankHandlerDeps,
  command: WiredCommand,
  characterId: string,
  task: BankLaneTask,
): HandlerResult | undefined {
  try {
    deps.lane.submit(characterId, task)
    return undefined
  } catch (err) {
    if (err instanceof BankLaneFullError) return ruleRejected(BANK_MESSAGES.laneFull, command.id)
    throw err
  }
}

/**
 * 대기열에서 차례가 온 명령 — 그때 상태로 다시 판정하고 거부도 본인에게 보낸다. 판정이 던지면 레인의
 * `onTaskError`(로그뿐)로 새지 않게 여기서 잡아 error 로그 + `error{internal}`로 답한다(스펙 §3.3 — 레인이 비었을
 * 때는 라우터가 같은 대응을 한다).
 */
function runQueued(
  deps: BankHandlerDeps,
  command: WiredCommand,
  characterId: string,
): Promise<void> | undefined {
  if (deps.liveRegistry.get(characterId) === undefined) return undefined
  let prepared: BankPrepared
  try {
    prepared = prepare(deps, command, characterId)
  } catch (err) {
    safeLogError(deps.logger)(
      { err, characterId, action: command.action },
      '대기한 은행 명령의 판정이 예상 밖 오류로 끝났다',
    )
    deps.sendToCharacter(characterId, makeErrorEvent('internal', BANK_INTERNAL_MESSAGE, command.id))
    return undefined
  }
  if (prepared.ok) return prepared.run()
  deps.sendToCharacter(characterId, prepared.error)
  return undefined
}

/** `item:bank{action, …}` 명령 핸들러 팩토리. */
export function createBankHandler(
  deps: BankHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 item:bank에만 이 핸들러를 연결한다.
    if (command.type !== 'item:bank') return undefined
    if (isUnwiredItemCommand(command)) {
      return makeErrorEvent(
        'unknown_type',
        `아직 연결되지 않은 은행 명령이다: ${command.action}`,
        command.id,
      )
    }
    const { characterId } = actor
    if (!deps.lane.isIdle(characterId)) {
      return submit(deps, command, characterId, () => runQueued(deps, command, characterId))
    }
    const prepared = prepare(deps, command, characterId)
    if (!prepared.ok) return prepared.error
    return submit(deps, command, characterId, prepared.run)
  }
}
