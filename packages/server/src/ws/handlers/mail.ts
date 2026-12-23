import { MAIL_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { BankLaneFullError, type BankLaneTask } from '../../bank/bankLane.js'
import { checkMailSendSync, checkPostOffice, type MailGateResult } from '../../mail/mailGates.js'
import {
  composeMail,
  deleteMail,
  readMail,
  sendMail,
  type MailServiceResult,
} from '../../mail/mailService.js'
import type { ActorContext } from '../actorContext.js'
import { safeLogError } from '../isolate.js'
import type { MailHandlerDeps } from '../mailDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 우편 명령 핸들러 — `mail:compose`·`mail:send`·`mail:read`·`mail:delete`(post-office-mail 계획 Story 5,
 * 스펙과 다르게 정한 점 1·2).
 *
 * ## 동기 게이트와 레인(`bankCommand.ts` 구조)
 * - 레인이 비어 있으면 동기 게이트(①우체국 ②받는 사람 인자)를 그 자리에서 돌린다. 거부는 반환값
 *   `error{rule_rejected}`이고 레인에 넣지 않는다. 통과하면 저장소 단계(③받는 사람 이하)를 레인에 넣고
 *   `undefined`를 돌려준다 — 결과는 정착 시점 `sendToCharacter`다.
 * - 레인이 바쁘면 **동기 단계째로** 대기열에 넣는다. 차례가 오면 그때 상태로 다시 판정하고 거부도
 *   `sendToCharacter`로 보낸다. 차례가 왔을 때 라이브가 없으면(세션 종료) 아무것도 하지 않는다.
 * - 대기열이 차면 포트 문구를 동기로 돌려준다(`MAIL_TEXT.busy`).
 * - 레인은 보낸이별이다. 확정은 그 안에서 받는 사람별 차례(`deps.perRecipient`)를 기다려 우편함 상한을 지킨다.
 *
 * 저장소 오류는 error 로그 + `error{internal}`로 답한다. 로그에는 편지 본문(`lines`)을 넣지 않는다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지) — 시그니처는 라우터 `CommandHandler`와 구조적으로 맞는다.
 */

type MailCommand = Extract<
  ClientCommand,
  { type: 'mail:compose' | 'mail:send' | 'mail:read' | 'mail:delete' }
>

/** 저장소를 처리할 수 없을 때의 내부 오류 문구. */
export const MAIL_INTERNAL_MESSAGE = '우편 일을 처리할 수 없습니다'

/** 동기 단계 결과 — 거부 이벤트 또는 레인에서 돌릴 저장소 단계. */
type MailPrepared =
  | { readonly ok: true; readonly run: () => Promise<MailServiceResult> }
  | { readonly ok: false; readonly error: ServerEvent }

function isMailCommand(command: ClientCommand): command is MailCommand {
  return (
    command.type === 'mail:compose' ||
    command.type === 'mail:send' ||
    command.type === 'mail:read' ||
    command.type === 'mail:delete'
  )
}

function internalError(command: MailCommand): ServerEvent {
  return makeErrorEvent('internal', MAIL_INTERNAL_MESSAGE, command.id)
}

/** 게이트 결과를 동기 단계 결과로 잇는다. */
function gated(
  gate: MailGateResult,
  command: MailCommand,
  run: () => Promise<MailServiceResult>,
): MailPrepared {
  if (!gate.ok) return { ok: false, error: ruleRejected(gate.message, command.id) }
  return { ok: true, run }
}

/** 동기 단계 — 라이브·방을 읽어 게이트를 보고, 통과하면 저장소 단계를 만든다. */
function prepare(deps: MailHandlerDeps, command: MailCommand, characterId: string): MailPrepared {
  const live = deps.liveRegistry.get(characterId)
  const room = deps.resolveRoom(characterId)
  if (live === undefined || room === undefined) return { ok: false, error: internalError(command) }
  const { store } = deps
  const sender = { id: characterId, name: live.character.name }
  switch (command.type) {
    case 'mail:compose': {
      const { recipient } = command
      return gated(checkMailSendSync({ roomFlags: room.flags, recipient }), command, () =>
        composeMail(store, sender, recipient ?? ''),
      )
    }
    case 'mail:send': {
      const input = { recipient: command.recipient, lines: command.lines }
      return gated(
        checkMailSendSync({ roomFlags: room.flags, recipient: command.recipient }),
        command,
        () => sendMail(store, sender, input, deps.nowDate(), deps.perRecipient),
      )
    }
    case 'mail:read':
      return gated(checkPostOffice(room.flags, 'read'), command, () => readMail(store, characterId))
    case 'mail:delete':
      return gated(checkPostOffice(room.flags, 'delete'), command, () =>
        deleteMail(store, characterId),
      )
  }
}

/** 저장소 단계를 돌려 결과를 본인에게 보낸다. 오류는 본문 없이 기록하고 `error{internal}`로 답한다. */
async function settleRun(
  deps: MailHandlerDeps,
  command: MailCommand,
  characterId: string,
  run: () => Promise<MailServiceResult>,
): Promise<void> {
  let result: MailServiceResult
  try {
    result = await run()
  } catch (err) {
    safeLogError(deps.logger)(
      { err, characterId, type: command.type },
      '우편 명령의 저장소 단계가 오류로 끝났다',
    )
    deps.sendToCharacter(characterId, internalError(command))
    return
  }
  deps.sendToCharacter(
    characterId,
    result.ok ? result.event : ruleRejected(result.message, command.id),
  )
}

/** 레인에 넣는다. 대기열이 차면 포트 문구를 돌려준다. 그 밖의 오류는 조립 오류라 그대로 던진다. */
function submit(
  deps: MailHandlerDeps,
  command: MailCommand,
  characterId: string,
  task: BankLaneTask,
): HandlerResult | undefined {
  try {
    deps.lane.submit(characterId, task)
    return undefined
  } catch (err) {
    if (err instanceof BankLaneFullError) return ruleRejected(MAIL_TEXT.busy, command.id)
    throw err
  }
}

/** 대기열에서 차례가 온 명령 — 라이브가 없으면 아무것도 하지 않고, 있으면 그때 상태로 다시 판정한다. */
function runQueued(
  deps: MailHandlerDeps,
  command: MailCommand,
  characterId: string,
): Promise<void> | undefined {
  if (deps.liveRegistry.get(characterId) === undefined) return undefined
  const prepared = prepare(deps, command, characterId)
  if (prepared.ok) return settleRun(deps, command, characterId, prepared.run)
  deps.sendToCharacter(characterId, prepared.error)
  return undefined
}

/** 우편 명령 핸들러 팩토리 — 네 type을 `command.type`으로 가른다. */
export function createMailHandler(
  deps: MailHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 우편 네 type에만 이 핸들러를 연결한다.
    if (!isMailCommand(command)) return undefined
    const { characterId } = actor
    if (!deps.lane.isIdle(characterId)) {
      return submit(deps, command, characterId, () => runQueued(deps, command, characterId))
    }
    const prepared = prepare(deps, command, characterId)
    if (!prepared.ok) return prepared.error
    const { run } = prepared
    return submit(deps, command, characterId, () => settleRun(deps, command, characterId, run))
  }
}
