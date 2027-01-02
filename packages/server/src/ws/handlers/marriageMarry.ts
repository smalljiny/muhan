import {
  ageFromPlayedSeconds,
  MARRIAGE_TEXT,
  type Character,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import { foldAscii } from '../../info/whoList.js'
import { MALE } from '../../items/flags.js'
import {
  isMarried,
  judgeMarry,
  type MarriagePerson,
  type MarryTarget,
} from '../../marriage/marriageRules.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import type { MarriageHandlerDeps } from '../marriageDeps.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { ChatNoticeEvent } from '../worldNotice.js'
import { subjectFrom } from './groupSubject.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { commitSpouse } from './marriageCommit.js'
import { notifyMarriage } from './marriageNotify.js'
import { claimWorldNotice } from './worldNoticeGate.js'

/**
 * 결혼(`marriage:marry`) 핸들러 — 원본 `marriage`(command11.c:1112-1228). 청혼·성혼·청혼 취소를 한 명령이
 * 겸한다. 판정은 `marriage/marriageRules.ts`가 맡고 여기서는 대상 해석·적용·송신을 잇는다(스펙 §3.4).
 *
 * - 판정부터 두 사람의 배우자 반영까지 한 동기 구간이라 레인이 필요 없다(D4).
 * - 상태를 모두 확정한 뒤에 송신한다. 송신 실패는 격리해 확정한 결과를 되돌리지 않는다.
 * - 은신을 풀지 않고 이름을 가리지 않는다(원본 `%s`).
 */

/** 판정 입력으로 옮긴다. 성별 미설정은 원본의 PMALES 꺼짐처럼 여성이다(D3). */
function personFrom(character: Character, now: number): MarriagePerson {
  const { id, flags } = subjectFrom(character, now)
  return {
    id,
    age: ageFromPlayedSeconds(character.playedSeconds),
    male: character.gender === MALE,
    married: isMarried(character),
    flags,
  }
}

/**
 * 이름으로 대상을 찾는다. 입력란이 이름을 소문자로 바꿔 보내므로 ASCII 대소문자를 접어 비교하되, 접은 이름이 같은
 * 사람이 둘 이상이면 누구인지 알 수 없어 찾지 못한 것으로 본다. 첫 사람을 고르면 `Kim`에게 청혼하려다 `kim`의
 * 청혼을 받아들여 남과 성혼할 수 있다. 본인은 늘 접속해 있으므로 다른 사람이 일치하면 세지 않는다.
 */
function findMarryTarget(
  entries: readonly LiveCharacter[],
  name: string,
  selfId: string,
): LiveCharacter | undefined {
  const wanted = foldAscii(name)
  const matches = entries.filter((entry) => foldAscii(entry.character.name) === wanted)
  const others = matches.filter((entry) => entry.character._id !== selfId)
  if (others.length === 0) return matches[0]
  return others.length === 1 ? others[0] : undefined
}

function marryTargetOf(
  deps: MarriageHandlerDeps,
  name: string,
  live: LiveCharacter | undefined,
  now: number,
): MarryTarget {
  if (name === '') return { kind: 'empty' }
  if (live === undefined) return { kind: 'missing' }
  const person = personFrom(live.character, now)
  return { kind: 'found', person, proposalTo: deps.ledger.proposalOf(person.id) }
}

/** 청혼 — 원장에 적고 상대에게 알린다(command11.c:1178-1192). */
function propose(deps: MarriageHandlerDeps, self: Character, target: Character): ServerEvent {
  deps.ledger.propose(self._id, target._id)
  notifyMarriage(deps, self._id, target._id, { kind: 'proposalReceived', name: self.name })
  return { type: 'marriage:result', result: { kind: 'proposed', name: target.name } }
}

/**
 * 성혼 — 행위자가 상대의 청혼을 받는다(command11.c:1201-1220). 원본 순서는 본인 → 상대 → 전체다. 본인 몫의 공지는
 * 응답에 실어 결과 뒤에 한 번만 받게 한다(D13).
 */
function accept(
  deps: MarriageHandlerDeps,
  self: LiveCharacter,
  proposer: LiveCharacter,
): readonly ServerEvent[] {
  const { _id: selfId, name: selfName } = self.character
  const { _id: proposerId, name: proposerName } = proposer.character
  deps.ledger.clear(selfId)
  deps.ledger.clear(proposerId)
  commitSpouse(deps, self, proposerName)
  commitSpouse(deps, proposer, selfName)

  notifyMarriage(deps, selfId, proposerId, { kind: 'proposalAccepted', name: selfName })
  // 청혼자가 먼저, 수락자가 나중이다(command11.c:1214).
  const married: ChatNoticeEvent = {
    type: 'chat:notice',
    notice: { kind: 'married', first: proposerName, second: selfName },
  }
  deps.announce(married, selfId)
  return [{ type: 'marriage:result', result: { kind: 'accepted', name: proposerName } }, married]
}

export function createMarryHandler(deps: MarriageHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 marriage:marry에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'marriage:marry') return undefined
    const scope = resolveLiveScope(deps, actor.characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope

    // 명령당 시각 1회 — 두 사람의 flags를 같은 시각으로 합성한다.
    const now = deps.now()
    const target = findMarryTarget(deps.liveRegistry.list(), command.target, actor.characterId)
    const verdict = judgeMarry({
      roomFlags: room.flags,
      actor: personFrom(live.character, now),
      actorProposalTo: deps.ledger.proposalOf(actor.characterId),
      target: marryTargetOf(deps, command.target, target, now),
    })

    if (verdict.kind === 'proposalCancelled') {
      deps.ledger.cancelProposal(actor.characterId)
      return { type: 'marriage:result', result: { kind: 'proposalCancelled' } }
    }
    if (verdict.kind === 'rejected') {
      return makeErrorEvent('rule_rejected', MARRIAGE_TEXT[verdict.reason], command.id)
    }
    // 청혼·성혼 판정은 찾은 대상에만 나온다 — 타입을 좁히는 방어선이다.
    if (target === undefined) {
      return makeErrorEvent('rule_rejected', MARRIAGE_TEXT.notFound, command.id)
    }
    if (verdict.kind === 'proposed') return propose(deps, live.character, target.character)
    return claimWorldNotice(deps, actor.characterId, now, command.id) ?? accept(deps, live, target)
  }
}
