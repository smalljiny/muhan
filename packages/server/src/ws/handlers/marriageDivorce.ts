import { MARRIAGE_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import type { BankLaneTask } from '../../bank/bankLane.js'
import { isMarried, judgeDivorce, type DivorceInput } from '../../marriage/marriageRules.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import { isolateCall, safeLogError } from '../isolate.js'
import type { MarriageHandlerDeps } from '../marriageDeps.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { broadcastWorldNotice, type ChatNoticeEvent } from '../worldNotice.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { submitOrReject } from './laneSteps.js'
import { commitSpouse } from './marriageCommit.js'
import { notifyMarriage } from './marriageNotify.js'
import { findLiveSpouse } from './marriageSpouse.js'
import { claimWorldNotice } from './worldNoticeGate.js'

/**
 * 이혼(`marriage:divorce`) 핸들러 — 원본 `divorce`(command11.c:1279-1339). 신청·수락·취소를 한 명령이 겸한다.
 * 판정은 `marriage/marriageRules.ts`가 맡고 여기서는 배우자 해석·적용·송신을 잇는다(스펙 §3.4).
 *
 * - 배우자가 라이브에 있으면 판정부터 적용까지 한 동기 구간이고 결과는 반환값이다.
 * - 라이브에 없을 때만 이름을 조회한다. 답이 오면 라이브를 새로 읽어 처음부터 동기로 다시 판정하고, 결과는
 *   `sendToCharacter`로 보낸다. 그 사이 상태가 바뀌었어도 낡은 판정을 적용하지 않는다.
 * - 조회 중에 온 이혼은 캐릭터별 레인에서 차례를 기다렸다가 그때 상태로 판정한다(`mail.ts` 선례).
 * - 은신을 풀지 않고 이름을 가리지 않는다(원본 `%s`).
 */

type DivorceCommand = Extract<ClientCommand, { type: 'marriage:divorce' }>

/** 원본에 없는 포트 문구 — 레인 포화와 조회 실패. */
const DIVORCE_BUSY = '배우자를 찾고 있습니다. 잠시 후 다시 하세요.'
const DIVORCE_INTERNAL = '이혼을 처리할 수 없습니다'

/** 끝난 이름 조회. 어느 이름의 답인지 함께 들고 있어야 다른 배우자에게 쓰지 않는다(C10). */
interface SpouseLookup {
  readonly name: string
  readonly exists: boolean
}

type DivorceStep =
  | { readonly kind: 'done'; readonly events: readonly ServerEvent[] }
  | { readonly kind: 'lookup'; readonly name: string }

function divorceInputOf(
  deps: MarriageHandlerDeps,
  self: LiveCharacter,
  spouse: LiveCharacter | undefined,
  known: SpouseLookup | undefined,
): DivorceInput {
  const { character } = self
  const { ledger } = deps
  if (!isMarried(character)) {
    return { married: false, proposing: ledger.proposalOf(character._id) !== undefined }
  }
  const divorceRequested = ledger.hasDivorceRequest(character._id)
  if (spouse !== undefined) {
    const mutual = spouse.character.spouseName === character.name
    const spouseRequested = ledger.hasDivorceRequest(spouse.character._id)
    return {
      married: true,
      divorceRequested,
      spouse: { kind: 'live', mutual, divorceRequested: spouseRequested },
    }
  }
  if (known === undefined) {
    return { married: true, divorceRequested, spouse: { kind: 'absent', lookup: 'unknown' } }
  }
  // 조회한 이름이 지금 배우자가 아니면 "없음"으로 볼 근거가 없다 — 존재한다고 보고 거부한다.
  const exists = known.exists || known.name !== character.spouseName
  return {
    married: true,
    divorceRequested,
    spouse: { kind: 'absent', lookup: exists ? 'exists' : 'gone' },
  }
}

/** 이혼 성립을 잡담 듣기 거부자와 행위자를 빼고 알린다(원본 `broadcast`, D13). 던지지 않는다. */
function announceDivorce(
  deps: MarriageHandlerDeps,
  notice: ChatNoticeEvent,
  actorId: string,
): void {
  const { liveRegistry, sendToCharacter } = deps
  const logError = safeLogError(deps.logger)
  // 순회 전 예외도 이미 확정한 이혼의 응답을 막지 않게 격리한다(`createWorldAnnouncer` 선례).
  isolateCall(logError, { actorId }, '이혼 공지 순회 실패', () => {
    broadcastWorldNotice({ liveRegistry, sendToCharacter, logError }, () => notice, {
      refuseNoBroadcast: true,
      exclude: actorId,
    })
  })
}

/** 신청 — 원장에 적고 배우자에게 알린다(command11.c:1318-1323). */
function request(
  deps: MarriageHandlerDeps,
  self: LiveCharacter,
  spouse: LiveCharacter,
): ServerEvent {
  const { _id: selfId, name } = self.character
  deps.ledger.requestDivorce(selfId)
  notifyMarriage(deps, selfId, spouse.character._id, { kind: 'divorceReceived', name })
  return { type: 'marriage:result', result: { kind: 'divorceRequested' } }
}

/** 수락 — 두 사람을 모두 해제한 뒤 배우자 → 전체 → 본인 순으로 알린다(command11.c:1325-1336). */
function accept(
  deps: MarriageHandlerDeps,
  self: LiveCharacter,
  requester: LiveCharacter,
): readonly ServerEvent[] {
  const { _id: selfId, name: selfName } = self.character
  const { _id: requesterId, name: requesterName } = requester.character
  deps.ledger.clear(selfId)
  deps.ledger.clear(requesterId)
  commitSpouse(deps, self, null)
  commitSpouse(deps, requester, null)

  notifyMarriage(deps, selfId, requesterId, { kind: 'divorceAccepted', name: selfName })
  // 수락자가 먼저, 신청자가 나중이다(command11.c:1335).
  const divorced: ChatNoticeEvent = {
    type: 'chat:notice',
    notice: { kind: 'divorced', first: selfName, second: requesterName },
  }
  announceDivorce(deps, divorced, selfId)
  const result: ServerEvent = {
    type: 'marriage:result',
    result: { kind: 'divorced', name: requesterName },
  }
  return self.character.noBroadcast === true ? [result] : [result, divorced]
}

/** 배우자가 없거나 나를 배우자로 보지 않는다 — 본인만 해제한다(command11.c:1304-1311, D6). */
function release(deps: MarriageHandlerDeps, self: LiveCharacter): ServerEvent {
  deps.ledger.clear(self.character._id)
  commitSpouse(deps, self, null)
  return { type: 'marriage:result', result: { kind: 'spouseGone' } }
}

/** 라이브를 새로 읽어 처음부터 판정하고 적용한다. 전 구간 동기다. `known`은 앞서 끝난 이름 조회다. */
function step(
  deps: MarriageHandlerDeps,
  command: DivorceCommand,
  characterId: string,
  known?: SpouseLookup,
): DivorceStep {
  const done = (...events: readonly ServerEvent[]): DivorceStep => ({ kind: 'done', events })
  const scope = resolveLiveScope(deps, characterId, command.id)
  if (!scope.ok) return done(scope.error)
  const { live } = scope
  const { spouseName } = live.character
  const spouse = findLiveSpouse(deps, live.character)

  const verdict = judgeDivorce(divorceInputOf(deps, live, spouse, known))
  switch (verdict.kind) {
    case 'rejected':
      return done(makeErrorEvent('rule_rejected', MARRIAGE_TEXT[verdict.reason], command.id))
    case 'proposalCancelled':
      deps.ledger.cancelProposal(characterId)
      return done({ type: 'marriage:result', result: { kind: 'proposalCancelled' } })
    case 'divorceCancelled':
      deps.ledger.cancelDivorce(characterId)
      return done({ type: 'marriage:result', result: { kind: 'divorceCancelled' } })
    case 'spouseGone':
      return done(release(deps, live))
    case 'lookup':
    case 'divorceRequested':
    case 'divorced':
      break
  }
  // 조회 판정은 기혼자에게만, 신청·수락 판정은 찾은 배우자에게만 나온다 — 타입을 좁히는 방어선이다.
  if (spouse === undefined) {
    return typeof spouseName === 'string'
      ? { kind: 'lookup', name: spouseName }
      : done(makeErrorEvent('rule_rejected', MARRIAGE_TEXT.notMarried, command.id))
  }
  if (verdict.kind !== 'divorced') return done(request(deps, live, spouse))
  const waiting = claimWorldNotice(deps, characterId, deps.now(), command.id)
  return waiting === undefined ? done(...accept(deps, live, spouse)) : done(waiting)
}

/** 레인에서 끝난 결과를 본인에게 순서대로 보낸다. */
function deliver(
  deps: MarriageHandlerDeps,
  characterId: string,
  events: readonly ServerEvent[],
): void {
  const logError = safeLogError(deps.logger)
  for (const event of events) {
    isolateCall(logError, { characterId }, '이혼 결과 송신 실패', () => {
      deps.sendToCharacter(characterId, event)
    })
  }
}

/** 배우자 이름을 조회한 뒤 다시 판정한다. 조회가 실패하면 상태를 바꾸지 않는다. */
async function lookupThenRetry(
  deps: MarriageHandlerDeps,
  command: DivorceCommand,
  characterId: string,
  name: string,
): Promise<void> {
  const internalError = makeErrorEvent('internal', DIVORCE_INTERNAL, command.id)
  let exists: boolean
  try {
    exists = (await deps.characterNames.findActiveByName(name)) !== null
  } catch (err) {
    safeLogError(deps.logger)(
      { err, characterId, type: command.type },
      '이혼 명령의 배우자 조회가 오류로 끝났다',
    )
    deliver(deps, characterId, [internalError])
    return
  }
  const retried = step(deps, command, characterId, { name, exists })
  // 조회 답을 넘기면 다시 조회하라는 판정은 나오지 않는다.
  deliver(deps, characterId, retried.kind === 'done' ? retried.events : [internalError])
}

/** 레인에 넣는다. 대기열이 차면 포트 문구를 돌려준다. */
function submit(
  deps: MarriageHandlerDeps,
  command: DivorceCommand,
  characterId: string,
  task: BankLaneTask,
): HandlerResult | undefined {
  return submitOrReject(deps.lookupLane, characterId, task, () =>
    makeErrorEvent('rule_rejected', DIVORCE_BUSY, command.id),
  )
}

export function createDivorceHandler(deps: MarriageHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 marriage:divorce에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'marriage:divorce') return undefined
    const { characterId } = actor
    const runQueued = (): Promise<void> | undefined => {
      const queued = step(deps, command, characterId)
      if (queued.kind === 'lookup') return lookupThenRetry(deps, command, characterId, queued.name)
      deliver(deps, characterId, queued.events)
      return undefined
    }
    if (!deps.lookupLane.isIdle(characterId)) return submit(deps, command, characterId, runQueued)

    const first = step(deps, command, characterId)
    if (first.kind === 'done') return first.events
    const { name } = first
    return submit(deps, command, characterId, () =>
      lookupThenRetry(deps, command, characterId, name),
    )
  }
}
