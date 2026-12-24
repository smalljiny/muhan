import { GROUP_TEXT, type ClientCommand, type GroupNotice, type ServerEvent } from 'shared'
import {
  judgeFollow,
  judgeLose,
  resolveFollowerByName,
  type FollowDecision,
  type FollowerCandidate,
} from '../../group/followRules.js'
import { MALE } from '../../items/flags.js'
import { F_ISSET, PDMINV, PINVIS } from '../../world/hexFlags.js'
import { detectsInvisible } from '../../world/occupantVisibility.js'
import type { ActorContext } from '../actorContext.js'
import type { GroupHandlerDeps } from '../groupDeps.js'
import { isolateCall, safeLogError } from '../isolate.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { nameSeenBy, subjectFrom, subjectOf, type Subject } from './groupSubject.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'

/**
 * 따라(`group:follow`)·내보내(`group:lose`) 핸들러 — 원본 `follow`(command4.c:626-718)·`lose`(:728-808).
 * 판정은 `group/followRules.ts`, 관계는 `group/followRegistry.ts`가 맡고 여기서는 은신 해제·대상 해석·상태
 * 변경·송신을 원본 순서로 잇는다(follow-group-commands 스펙 §3.5).
 *
 * - 은신(PHIDDN)은 대상 해석 전에 풀고 거부여도 풀린 채다(:647·:767). 인자 없는 내보내는 풀지 않는다.
 * - 거부는 `error{rule_rejected}` 1건이고 관계·통지가 없다.
 * - 본인이 PDMINV면 다른 사람에게 알리지 않는다(:686·:710·:762·:800).
 * - 통지 이름은 원본 `%M`이라 수신자 시점으로 가린다(null). `group:followed`는 원본 `%s`라 가리지 않는다(:685·:709).
 * - 내보내의 방 통지는 원본에서도 인자 누락(:802)으로 아무에게도 가지 않아 보내지 않는다(L8, D8).
 */

/** 자기 자신을 가리키는 인자(command4.c:648). */
const SELF_WORD = '나'

const LEADER_NAME_MISSING = '대장 이름을 해석할 수 없습니다'

/** 본인 이름을 그 수신자 시점으로 실은 통지 하나를 보낸다. 본인이 PDMINV면 보내지 않는다. */
function notifyAbout(
  deps: GroupHandlerDeps,
  self: Subject,
  recipientId: string,
  kind: Extract<
    GroupNotice['kind'],
    'followerSwitched' | 'followStarted' | 'followerQuit' | 'expelled'
  >,
): void {
  if (F_ISSET(self.flags, PDMINV)) return
  const fields = { actorId: self.id, recipientId, kind }
  isolateCall(safeLogError(deps.logger), fields, '추종 통지 송신 실패 — 건너뛴다', () => {
    const name = nameSeenBy(self, recipientId, deps.resolveActorFlags(recipientId))
    deps.sendToCharacter(recipientId, { type: 'group:notice', notice: { kind, name } })
  })
}

/** 두 사람을 뺀 방 사람에게 알린다. 두 이름을 관찰자마다 따로 가린다(command4.c:712-713). */
function notifyRoom(
  deps: GroupHandlerDeps,
  room: Parameters<GroupHandlerDeps['sendToRoom']>[0],
  self: Subject,
  leader: Subject,
): void {
  if (F_ISSET(self.flags, PDMINV)) return
  const fields = { actorId: self.id, roomId: room.roomId, kind: 'followObserved' }
  isolateCall(safeLogError(deps.logger), fields, '추종 방 통지 송신 실패 — 건너뛴다', () => {
    const observedBy = (observerId: string): ServerEvent => {
      const observerFlags = deps.resolveActorFlags(observerId)
      const notice: GroupNotice = {
        kind: 'followObserved',
        follower: nameSeenBy(self, observerId, observerFlags),
        leader: nameSeenBy(leader, observerId, observerFlags),
      }
      return { type: 'group:notice', notice }
    }
    deps.sendToRoom(room, observedBy, new Set([self.id, leader.id]))
  })
}

type FollowRefusal = Exclude<FollowDecision, { readonly kind: 'follow' | 'unfollow-only' }>

function followRefusalText(refusal: FollowRefusal): string {
  switch (refusal.kind) {
    case 'not-here':
      return GROUP_TEXT.followNotHere
    case 'self-alone':
      return GROUP_TEXT.followSelf
    case 'already-following-you':
      return GROUP_TEXT.alreadyFollowingYou(refusal.pronoun)
  }
}

/** `group:follow` 핸들러 팩토리. */
export function createFollowHandler(deps: GroupHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 group:follow에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'group:follow') return undefined
    const selfId = actor.characterId
    const now = deps.now()
    const scope = resolveLiveScope(deps, selfId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope
    const self = subjectFrom(live.character, now)

    // F2 command4.c:647 → F3 :648-650
    deps.releaseStealth(selfId)
    const targetId =
      command.target === SELF_WORD
        ? selfId
        : deps.resolveRoomPlayer(
            room,
            command.target,
            { characterId: selfId, flags: self.flags },
            command.ordinal,
          )

    const target = targetId === undefined ? undefined : deps.liveRegistry.get(targetId)
    const decision = judgeFollow({
      selfId,
      targetId,
      leaderOfSelf: deps.followRegistry.leaderOf(selfId),
      leaderOfTarget: targetId === undefined ? undefined : deps.followRegistry.leaderOf(targetId),
      targetIsMale: target?.character.gender === MALE,
    })
    if (decision.kind !== 'follow' && decision.kind !== 'unfollow-only') {
      return makeErrorEvent('rule_rejected', followRefusalText(decision), command.id)
    }

    // 관계를 바꾸기 전에 응답에 쓸 이름을 모두 해석한다.
    const { previousLeaderId } = decision
    const previousLeader =
      previousLeaderId === undefined ? null : deps.resolveCharacterName(previousLeaderId) || null
    const leader = decision.kind === 'follow' ? subjectOf(deps, decision.leaderId) : undefined
    const nameMissing = decision.kind === 'follow' ? leader === undefined : previousLeader === null
    if (nameMissing) {
      return makeErrorEvent('internal', LEADER_NAME_MISSING, command.id)
    }

    // F7 command4.c:668-689
    if (previousLeaderId !== undefined) {
      deps.followRegistry.unfollow(selfId)
      notifyAbout(deps, self, previousLeaderId, 'followerSwitched')
    }
    // F9 command4.c:694-707 → F10 :709-714. `나`면 해제에서 끝난다(F8 :691).
    if (leader !== undefined) {
      deps.followRegistry.follow(selfId, leader.id)
      notifyAbout(deps, self, leader.id, 'followStarted')
      notifyRoom(deps, room, self, leader)
    }
    return {
      type: 'group:followed',
      previousLeader,
      leader: leader?.name ?? null,
    }
  }
}

/** 나를 따르는 사람을 최근 순 후보로 만든다. 이름이 해석되지 않으면 뺀다. */
function followerCandidates(deps: GroupHandlerDeps, selfId: string): readonly FollowerCandidate[] {
  return deps.followRegistry
    .followersOf(selfId)
    .map((id) => subjectOf(deps, id))
    .filter((subject) => subject !== undefined)
    .map(({ id, name, flags }) => ({ id, name, invisible: F_ISSET(flags, PINVIS) }))
}

/** `group:lose` 핸들러 팩토리. */
export function createLoseHandler(deps: GroupHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 group:lose에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'group:lose') return undefined
    const selfId = actor.characterId
    const now = deps.now()
    const scope = resolveLiveScope(deps, selfId, command.id)
    if (!scope.ok) return scope.error
    const self = subjectFrom(scope.live.character, now)
    const { target, ordinal } = command

    let matched: FollowerCandidate | undefined
    if (target !== undefined) {
      // L3 command4.c:767 — 이름을 준 때만 은신을 푼다.
      deps.releaseStealth(selfId)
      const candidates = followerCandidates(deps, selfId)
      matched = resolveFollowerByName(candidates, target, ordinal, detectsInvisible(self.flags))
    }
    const decision = judgeLose({
      hasTarget: target !== undefined,
      leaderOfSelf: deps.followRegistry.leaderOf(selfId),
      matchedFollowerId: matched?.id,
    })

    // 본인 시점 표시 이름(원본 `%M`, command4.c:761·:799).
    const seenBySelf = (id: string): string | null => {
      const subject = subjectOf(deps, id)
      return subject === undefined ? null : nameSeenBy(subject, selfId, self.flags)
    }
    switch (decision.kind) {
      case 'not-following':
        return makeErrorEvent('rule_rejected', GROUP_TEXT.loseNotFollowing, command.id)
      case 'not-follower':
        return makeErrorEvent('rule_rejected', GROUP_TEXT.loseNotFollower, command.id)
      case 'quit': // L2 command4.c:745-764
        deps.followRegistry.unfollow(selfId)
        notifyAbout(deps, self, decision.leaderId, 'followerQuit')
        return { type: 'group:lost', role: 'leader', name: seenBySelf(decision.leaderId) }
      case 'expel': // L6·L7 command4.c:783-801
        deps.followRegistry.unfollow(decision.followerId)
        notifyAbout(deps, self, decision.followerId, 'expelled')
        return { type: 'group:lost', role: 'follower', name: seenBySelf(decision.followerId) }
    }
  }
}
