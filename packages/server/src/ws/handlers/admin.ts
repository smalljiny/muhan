import {
  normalizeChatText,
  type AdminResultEvent,
  type AdminRunCommand,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import type { AdminAccount } from '../../admin/adminStore.js'
import { ADMIN_MESSAGES } from '../../admin/messages.js'
import { restrictAccount, type RestrictActor } from '../../admin/restrictAccount.js'
import { RoleError, assertRole } from '../../auth/assertRole.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { isMarkedInWho } from '../../info/whoList.js'
import type { ActorContext } from '../actorContext.js'
import type { AdminHandlerDeps } from '../adminDeps.js'
import type { AdminSession } from '../adminSessions.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import { announcementNotice, broadcastWorldNotice } from '../worldNotice.js'
import { echoResult } from './echo.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'
import { settleToSelf, submitOrReject } from './laneSteps.js'

/**
 * 관리 명령 핸들러 — `admin:run`(essential-admin-commands 스펙 §3.2~§3.5).
 *
 * 친 사람마다 직렬 레인에서 라이브 확인 → 계정 읽기 → 역할 → 명령의 판정 → 기록 → 답의 차례로 한다.
 *
 * - 역할이 `dm`보다 낮으면 없는 명령과 같은 답(`echoResult`)을 준다. 역할을 인자보다 먼저 보므로 거부 문구는 역할을
 *   통과한 사람에게만 나간다. 레인이 가득 찼거나 라이브가 없어 역할을 알 수 없을 때도 같은 답이다.
 * - 계정을 읽지 못한 것과 문서가 없는 것은 권한 없음이 아니라 `error{internal}`이다.
 * - 시도마다 기록 한 줄을 남긴다. 기록이 실패해도 답은 나간다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지) — 시그니처는 라우터 `CommandHandler`와 구조적으로 맞는다.
 */

type AdminUser = Extract<AdminResultEvent, { kind: 'users' }>['users'][number]

type AttemptResult = 'ok' | 'rejected' | 'forbidden' | 'failed'

/** 명령 하나의 결과 — 기록에 남길 값과 본인에게 보낼 답(없으면 보내지 않는다). */
interface Outcome {
  readonly result: AttemptResult
  readonly reply?: ServerEvent
}

/** 한 번의 시도 — 친 명령, 친 사람, 칠 때의 이름(라이브가 없었으면 null). */
interface Attempt {
  readonly command: AdminRunCommand
  readonly actor: ActorContext
  readonly characterName: string | null
}

/** 시도를 기록한다. 던지지 않는다. */
function record(deps: AdminHandlerDeps, attempt: Attempt, result: AttemptResult): void {
  const { command, actor, characterName } = attempt
  const fields = {
    event: 'admin.command',
    accountId: actor.accountId,
    characterId: actor.characterId,
    characterName,
    line: command.line,
    result,
  }
  const { auditLogger } = deps.store
  try {
    if (result === 'forbidden') auditLogger.warn(fields, '관리 명령 시도')
    else auditLogger.info(fields, '관리 명령 시도')
  } catch {
    // 기록 실패가 명령의 답을 막지 않는다
  }
}

/** 계정을 읽는다. 문서가 없으면 읽지 못한 것으로 보고 던진다. */
async function requireAccount(deps: AdminHandlerDeps, accountId: string): Promise<AdminAccount> {
  const account = await deps.store.findAccount(accountId)
  if (account === null) throw new Error('친 사람의 계정 문서가 없다')
  return account
}

/** 관리 명령을 쓸 수 있는 역할인지. `RoleError`만 거짓으로 바꾸고 다른 오류는 그대로 던진다. */
function isPermitted(account: AdminAccount): boolean {
  try {
    assertRole(account, 'dm')
    return true
  } catch (err) {
    if (err instanceof RoleError) return false
    throw err
  }
}

/** `*방송` — 보낸 사람과 잡담듣기를 끈 사람을 포함해 모두에게 보낸다(원본 `broadcast_all`). */
function broadcast(deps: AdminHandlerDeps, rawText: string, id: string | undefined): Outcome {
  const text = normalizeChatText(rawText)
  if (text === '') {
    return { result: 'rejected', reply: ruleRejected(ADMIN_MESSAGES.broadcastEmpty, id) }
  }
  const { liveRegistry, sendToCharacter, logger } = deps
  const event = announcementNotice(text)
  broadcastWorldNotice(
    { liveRegistry, sendToCharacter, logError: safeLogError(logger) },
    () => event,
    { refuseNoBroadcast: false },
  )
  return { result: 'ok' }
}

/** 접속 하나를 한 줄로 만든다. 라이브가 없으면 undefined, 방을 찾지 못하면 방만 null이다. */
function adminUser(
  deps: AdminHandlerDeps,
  session: AdminSession,
  now: number,
): AdminUser | undefined {
  const { characterId, idleSeconds, disconnected } = session
  const character = deps.liveRegistry.get(characterId)?.character
  if (character === undefined) return undefined
  const room = deps.resolveRoomById(character.currentRoom)
  return {
    name: character.name,
    level: character.level,
    class: character.class,
    invisible: isMarkedInWho(composeCharacterFlags(character, now)),
    room: room === undefined ? null : { roomId: room.roomId, name: room.name },
    idleSeconds,
    disconnected,
  }
}

/**
 * `*누구` — `누구`와 달리 친 사람의 눈멂도 대상의 은신과 투명도 보지 않는다(원본 `dm_users`). 한 사람의 줄을
 * 만들다 던지면 그 사람만 뺀다.
 */
function listUsers(deps: AdminHandlerDeps): Outcome {
  const logError = safeLogError(deps.logger)
  const now = deps.now()
  const users = deps.sessions.list().flatMap((session) => {
    try {
      return adminUser(deps, session, now) ?? []
    } catch (err) {
      logError({ err, characterId: session.characterId }, '접속자 한 명의 줄을 만들지 못했다')
      return []
    }
  })
  return { result: 'ok', reply: { type: 'admin:result', kind: 'users', users } }
}

/** `*제한` — 판정은 `restrictAccount`가 한다. */
async function restrict(
  deps: AdminHandlerDeps,
  actor: RestrictActor,
  args: readonly string[],
  id: string | undefined,
): Promise<Outcome> {
  const { store, sessions } = deps
  const outcome = await restrictAccount({ store, connections: sessions }, actor, args)
  if (!outcome.ok) return { result: 'rejected', reply: ruleRejected(outcome.message, id) }
  const { name, released } = outcome
  return { result: 'ok', reply: { type: 'admin:result', kind: 'restricted', name, released } }
}

/** 역할을 통과한 명령을 처리한다. */
function runAction(
  deps: AdminHandlerDeps,
  actor: RestrictActor,
  { action, id }: AdminRunCommand,
): Outcome | Promise<Outcome> {
  switch (action.kind) {
    case 'broadcast':
      return broadcast(deps, action.text, id)
    case 'users':
      return listUsers(deps)
    case 'restrict':
      return restrict(deps, actor, action.args, id)
  }
}

/** 레인 차례의 판정. 차례가 왔을 때 친 사람이 이미 나갔으면 실행하지도 답하지도 않는다. */
async function judge(deps: AdminHandlerDeps, { command, actor }: Attempt): Promise<Outcome> {
  if (deps.liveRegistry.get(actor.characterId) === undefined) return { result: 'failed' }
  const account = await requireAccount(deps, actor.accountId)
  if (!isPermitted(account)) {
    return { result: 'forbidden', reply: echoResult(command.line, command.id) }
  }
  return runAction(deps, { accountId: actor.accountId, role: account.role }, command)
}

/** 레인 차례 — 판정하고 기록한 다음 답한다. */
function runAdmin(deps: AdminHandlerDeps, attempt: Attempt): Promise<void> {
  const { command, actor } = attempt
  return settleToSelf(
    deps,
    {
      characterId: actor.characterId,
      type: command.type,
      failureLog: '관리 명령이 오류로 끝났다',
      failureEvent: () => makeErrorEvent('internal', ADMIN_MESSAGES.internal, command.id),
    },
    async () => {
      let outcome: Outcome
      try {
        outcome = await judge(deps, attempt)
      } catch (err) {
        record(deps, attempt, 'failed')
        throw err
      }
      record(deps, attempt, outcome.result)
      return outcome.reply
    },
  )
}

/** 관리 명령 핸들러 팩토리. */
export function createAdminHandler(
  deps: AdminHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 admin:run에만 이 핸들러를 연결한다.
    if (command.type !== 'admin:run') return undefined
    const live = deps.liveRegistry.get(actor.characterId)
    const attempt: Attempt = { command, actor, characterName: live?.character.name ?? null }
    const failWithoutRole = (): ServerEvent => {
      record(deps, attempt, 'failed')
      return echoResult(command.line, command.id)
    }
    if (live === undefined) return failWithoutRole()
    return submitOrReject(
      deps.lane,
      actor.characterId,
      () => runAdmin(deps, attempt),
      failWithoutRole,
    )
  }
}
