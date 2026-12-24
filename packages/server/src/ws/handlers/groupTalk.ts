import {
  GROUP_TEXT,
  normalizeChatText,
  type Character,
  type ClientCommand,
  type GroupMemberView,
  type ServerEvent,
} from 'shared'
import { applyVitals } from '../../combat/applyVitals.js'
import { DM } from '../../combat/constants.js'
import type { FollowGroup } from '../../group/followRegistry.js'
import { judgeGroupList, planGroupSay, type GroupSayPerson } from '../../group/followRules.js'
import { F_ISSET, PDMINV, PINVIS, PSILNC } from '../../world/hexFlags.js'
import type { ActorContext } from '../actorContext.js'
import type { GroupHandlerDeps } from '../groupDeps.js'
import { isolateCall, safeLogError } from '../isolate.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { nameSeenBy, subjectFrom, type Subject } from './groupSubject.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'

/**
 * 그룹 목록(`group:list`)·그룹말(`group:say`) 핸들러 — 원본 `group`(command4.c:817-871)·`gtalk`
 * (command10.c:244-318). 판정은 `group/followRules.ts`, 관계는 `group/followRegistry.ts`가 맡고 여기서는 그룹원
 * 해석·이름 가림·송신을 잇는다(follow-group-commands 스펙 §3.5).
 *
 * - 둘 다 은신을 풀지 않고, 그룹원이 어느 방에 있든 다룬다.
 * - 거부는 `error{rule_rejected}` 1건이고 아무에게도 보내지 않는다.
 * - 라이브 엔트리가 없는 그룹원은 이름도 체력도 없어 뺀다. 세션 종료가 관계를 정리하므로 정상 흐름에는 없다.
 * - 그룹말은 듣기거부 목록(`ignore`)을 보지 않고 운영자 도청(command10.c:312-314)을 옮기지 않는다(D10).
 */

const LEADER_MISSING = '대장을 찾을 수 없습니다'

/** 그룹에 속한 한 사람 — 문서와 한 번만 합성한 flags, 판정 입력(듣기 거부·PDMINV). */
interface GroupPerson extends Subject, GroupSayPerson {
  readonly character: Character
}

interface GroupParty {
  readonly ok: true
  readonly self: GroupPerson
  readonly group: FollowGroup | undefined
  /** 대장. 그룹이 없으면 원본처럼 본인이다(command4.c:839, command10.c:262). */
  readonly leader: GroupPerson
  /** 대장을 뺀 그룹원, 최근 순. 본인이 따르는 사람이면 본인도 들어 있다. */
  readonly members: readonly GroupPerson[]
}

/** 본인과 그룹 사람들을 해석한다. 본인·방·대장이 없으면 `error{internal}`을 돌려준다. */
function resolveParty(
  deps: GroupHandlerDeps,
  selfId: string,
  correlationId: string | undefined,
): GroupParty | { readonly ok: false; readonly error: ServerEvent } {
  const now = deps.now()
  const scope = resolveLiveScope(deps, selfId, correlationId)
  if (!scope.ok) return scope
  const personFrom = (character: Character): GroupPerson => {
    const subject = subjectFrom(character, now)
    return {
      ...subject,
      character,
      noTells: character.noTells === true,
      dmInvisible: F_ISSET(subject.flags, PDMINV),
    }
  }
  const self = personFrom(scope.live.character)
  const personOf = (id: string): GroupPerson | undefined => {
    if (id === selfId) return self
    const live = deps.liveRegistry.get(id)
    return live === undefined ? undefined : personFrom(live.character)
  }

  const group = deps.followRegistry.groupOf(selfId)
  if (group === undefined) return { ok: true, self, group, leader: self, members: [] }
  const leader = personOf(group.leaderId)
  if (leader === undefined) {
    return { ok: false, error: makeErrorEvent('internal', LEADER_MISSING, correlationId) }
  }
  const members = group.memberIds.map(personOf).filter((person) => person !== undefined)
  return { ok: true, self, group, leader, members }
}

/**
 * 목록 한 줄. 세션 중 체력·도력의 기준은 전투상태이고, 없으면 문서 값이다(D11). 전투상태의 음수는
 * `character:stats`와 같이 0으로 자른다.
 */
function memberView(deps: GroupHandlerDeps, person: GroupPerson): GroupMemberView {
  const { character } = person
  const state = deps.combatRegistry.get(person.id)
  const { hpCurrent, mpCurrent } = state === undefined ? character : applyVitals(character, state)
  return {
    name: person.name,
    invisible: F_ISSET(person.flags, PINVIS),
    hp: hpCurrent,
    mp: mpCurrent,
  }
}

/**
 * `group:list` 핸들러 팩토리. 투명한 사람은 관찰자의 감지와 무관하게 이름과 투명 표시가 나온다(misc.c:142-144).
 *
 * PDMINV 대장은 class가 DM 미만인 관찰자에게 이름을 가린다. 원본은 가린 이름에 `(*)`를 붙이지 않으므로
 * (misc.c:138-140) 투명 여부도 싣지 않는다. 원본 호출은 DMF 없이 INV만 넘겨(command4.c:848) DM에게도
 * 가리지만, 포트는 DM에게 보인다(D11).
 */
export function createGroupListHandler(deps: GroupHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 group:list에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'group:list') return undefined
    const party = resolveParty(deps, actor.characterId, command.id)
    if (!party.ok) return party.error
    const { self, group, leader, members } = party

    const decision = judgeGroupList(group, members)
    if (decision.kind === 'none') {
      return makeErrorEvent('rule_rejected', GROUP_TEXT.groupNone, command.id)
    }
    const listedIds = new Set(decision.memberIds)
    const leaderView = memberView(deps, leader)
    const leaderHidden = leader.dmInvisible && self.character.class < DM
    return {
      type: 'group:members',
      leader: leaderHidden ? { ...leaderView, name: null, invisible: false } : leaderView,
      members: members
        .filter(({ id }) => listedIds.has(id))
        .map((member) => memberView(deps, member)),
    }
  }
}

const SAY_REFUSAL_TEXT = {
  none: GROUP_TEXT.gtalkNone,
  empty: GROUP_TEXT.gtalkEmpty,
  silenced: GROUP_TEXT.gtalkSilenced,
} as const

/**
 * `group:say` 핸들러 팩토리. 화자 이름은 원본 `%M`이라 수신자마다 따로 가리고(command10.c:290·:308), 듣기를
 * 거부한 사람의 이름은 `%s`라 가리지 않는다(:287·:305). 화자 본인은 응답으로 받으며 가리지 않는다.
 */
export function createGroupSayHandler(deps: GroupHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 group:say에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'group:say') return undefined
    const party = resolveParty(deps, actor.characterId, command.id)
    if (!party.ok) return party.error
    const { self, group, leader, members } = party

    const plan = planGroupSay({
      group,
      sender: { id: self.id, class: self.character.class },
      text: command.text,
      silenced: F_ISSET(self.flags, PSILNC),
      members,
      leader,
    })
    if (plan.kind !== 'deliver') {
      return makeErrorEvent('rule_rejected', SAY_REFUSAL_TEXT[plan.kind], command.id)
    }

    const text = normalizeChatText(command.text)
    const saidBy = (speakerName: string | null): ServerEvent => ({
      type: 'group:said',
      speakerCharacterId: speakerName === null ? null : self.id,
      speakerName,
      text,
    })
    const logError = safeLogError(deps.logger)
    const people = new Map([...members, leader].map((person) => [person.id, person]))
    for (const id of plan.recipients) {
      const recipient = people.get(id)
      if (id === self.id || recipient === undefined) continue
      const fields = { actorId: self.id, recipientId: id }
      isolateCall(logError, fields, '그룹말 송신 실패 — 건너뛴다', () => {
        deps.sendToCharacter(id, saidBy(nameSeenBy(self, id, recipient.flags)))
      })
    }
    const refusals = plan.refusals.map(({ name, leader: isLeader }): ServerEvent => ({
      type: 'group:notice',
      notice: { kind: 'refusing', name, leader: isLeader },
    }))
    return [...refusals, saidBy(self.name)]
  }
}
