import { VOTE_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { BankLaneFullError } from '../../bank/bankLane.js'
import { castVote, openVote, voteGateMessage, type VoteOutcome } from '../../vote/voteService.js'
import type { ActorContext } from '../actorContext.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { VoteHandlerDeps } from '../voteDeps.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 투표 명령 핸들러 — `vote:open`·`vote:cast`(vote-booth-ballot 스펙 §3.5).
 *
 * 동기 반환은 라이브 없음(`error{internal}`), 나이·투표소 거부(command11.c:197-205), 레인 포화뿐이다. 나머지는
 * 두 명령이 나눠 쓰는 캐릭터별 직렬 레인에서 돌고 정착 시점에 본인에게 `sendToCharacter`로 보낸다.
 *
 * 저장소 오류는 error 로그 + `error{internal}`로 답한다. 로그에는 투표 내용을 넣지 않는다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지) — 시그니처는 라우터 `CommandHandler`와 구조적으로 맞는다.
 */

type VoteCommand = Extract<ClientCommand, { type: 'vote:open' | 'vote:cast' }>
type VoteHandler = (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined
/** 레인 차례에 도는 흐름. 라이브가 없으면(세션 종료) `undefined`다. */
type VoteFlow = () => Promise<VoteOutcome | undefined>

function internalError(command: VoteCommand): ServerEvent {
  return makeErrorEvent('internal', VOTE_TEXT.internal, command.id)
}

/** 레인 차례 — 흐름의 결과나 거부를 본인에게 보낸다. 흐름이 `undefined`면 보내지 않는다. */
async function runVote(
  deps: VoteHandlerDeps,
  command: VoteCommand,
  characterId: string,
  flow: VoteFlow,
): Promise<void> {
  let outcome: VoteOutcome | undefined
  try {
    outcome = await flow()
  } catch (err) {
    safeLogError(deps.logger)(
      { err, characterId, type: command.type },
      '투표 명령의 저장소 단계가 오류로 끝났다',
    )
    deps.sendToCharacter(characterId, internalError(command))
    return
  }
  if (outcome === undefined) return
  deps.sendToCharacter(
    characterId,
    outcome.kind === 'done' ? outcome.event : ruleRejected(outcome.message, command.id),
  )
}

/** 두 명령의 공통 앞단 — 라이브·게이트를 동기로 본 뒤 흐름을 레인에 넣는다. */
function submitVote(
  deps: VoteHandlerDeps,
  command: VoteCommand,
  characterId: string,
  flow: VoteFlow,
): HandlerResult | undefined {
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return internalError(command)
  const refusal = voteGateMessage(deps, live.character)
  if (refusal !== undefined) return ruleRejected(refusal, command.id)
  try {
    deps.lane.submit(characterId, () => runVote(deps, command, characterId, flow))
    return undefined
  } catch (err) {
    if (err instanceof BankLaneFullError) return ruleRejected(VOTE_TEXT.busy, command.id)
    throw err
  }
}

/** 투표 열기 핸들러 팩토리. */
export function createVoteOpenHandler(deps: VoteHandlerDeps): VoteHandler {
  return (command, { characterId }) => {
    // defensive narrow — 라우터는 vote:open에만 이 핸들러를 연결한다.
    if (command.type !== 'vote:open') return undefined
    return submitVote(deps, command, characterId, () => openVote(deps, characterId))
  }
}

/** 투표 확정 핸들러 팩토리. */
export function createVoteCastHandler(deps: VoteHandlerDeps): VoteHandler {
  return (command, { characterId }) => {
    // defensive narrow — 라우터는 vote:cast에만 이 핸들러를 연결한다.
    if (command.type !== 'vote:cast') return undefined
    return submitVote(deps, command, characterId, () => castVote(deps, characterId, command))
  }
}
