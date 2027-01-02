import {
  stripForbiddenChatChars,
  TALK_TEXT,
  type ClientCommand,
  type CreatureInstance,
  type RoomNode,
  type ServerEvent,
  type TalkAction,
  type TalkActorAction,
  type TalkRepliedEvent,
  type TalkSeenAction,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { registerEnemy } from '../../combat/enmity.js'
import { carryState } from '../../items/carryState.js'
import { purchaseTransition } from '../../items/flagTransitions.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import { isQuestCompleted } from '../../quest/quests.js'
import { judgeTalk, type TalkOutcome } from '../../talk/judgeTalk.js'
import { judgeGive, planSocial, type GiveOutcome, type SocialPlan } from '../../talk/talkActions.js'
import { findTalkEntries } from '../../talk/talkCorpus.js'
import { executeTalkCast } from './talkCast.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { resolveRoomCreature, resolveRoomCreatureById } from '../../world/roomTargetResolvers.js'
import type { ActorContext } from '../actorContext.js'
import { isolateCall, pushThenRun, safeLogError } from '../isolate.js'
import { actorObservedForFlags } from '../observerBroadcast.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import type { TalkHandlerDeps } from '../talkDeps.js'
import { toRoomTargetSelector } from '../targetSelector.js'
import { insertAllWithEvents, resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import {
  commitQuestCompletion,
  prepareQuestCompletion,
  questCompletedEvents,
} from './questCommit.js'

/**
 * `talk:ask{target, ordinal?, keyword?, id?}` 또는 `talk:ask{instanceId, keyword?, id?}` — 같은 방 몬스터와
 * 이야기한다(오라클 `talk`·`talk_action`, `legacy/muhan/src/command8.c:798-1010`, monster-keyword-talk 스펙 §3.7).
 *
 * ## 처리 순서(스펙 §3.7 표 0~8)
 * 0. narrow → `resolveLiveScope`(라이브·방 없으면 `error{internal}`) → 행위자 flags 합성(은신을 풀면 다시 합성).
 * 1. `resolveTalkTarget` 없음 → `notHere`(:816-822). 사람은 찾지 않는다. 은신도 풀지 않는다. 이름 지목과 id 지목은
 *    이 단계만 다르다.
 * 2. `releaseStealth`(:824) — 이후 단계는 해제된 엔트리를 쓴다.
 * 3. `judgeTalk`(:826-868). 키워드는 이어진 결합 문자를 셋까지만 남긴 값으로 답을 찾고, 7의 관찰자에게도 같은
 *    값을 보낸다. 와이어를 통과한 키워드는 정리해도 비지 않는다.
 * 4. 기본 대화·으쓱의 `hostile`이면 적으로 등록한다(:840-841·:866-867).
 * 5. 키워드가 일치하면 응답 뒤 행동을 한다(:883-1010). 주문 행동은 실행기(`talkCast.ts`)가 원본 case 3 순서로 실행한다.
 * 6. 주기 성공이면 새 소유 문서를 검증한 뒤 한 동기 블록에서 소지품에 넣고 한 번 저장 표시한다(D12).
 *    검증에 실패하면 로그 + `error{internal}`이고 소지품은 그대로다. 임무 물건이면 완료도 함께 확정한다(`questCommit.ts`).
 * 7. 관찰자 `talk:observed` — 본인 제외, 투명 행위자를 못 보는 관찰자는 건너뜀, `silent`는 보내지 않는다.
 * 8. 본인 반환 `[inventory:added(주기 성공일 때), talk:replied]`. 임무 물건이면 `quest:completed`·`character:stats`가 뒤따른다.
 *
 * 침묵·실명·전투·대기 판정이 없다. 적대는 등록만 하고 공격은 다음 전투 틱이 한다.
 */

type TalkCommand = Extract<ClientCommand, { type: 'talk:ask' }>
type SocialAction = Extract<TalkAction, { kind: 'social' }>
type GiveRefusal = Extract<TalkActorAction, { kind: 'giveRefused' }>['reason']

/** 받을 물건을 만들 수 없을 때(데이터 오류) 본인에게 보내는 내부 오류 문구. */
const TALK_INTERNAL_MESSAGE = '대화를 처리할 수 없습니다'

/** 주기 거부 판정 → 와이어 사유. `Record`가 거부 사유 누락을 컴파일에서 막는다. */
const GIVE_REFUSALS: Record<Exclude<GiveOutcome['kind'], 'give'>, GiveRefusal> = {
  'no-template': 'noTemplate',
  full: 'full',
  'quest-item': 'questItem',
}

/** 몬스터를 찾은 뒤의 대화 한 건 — `live`는 은신을 푼 엔트리다. */
interface TalkScene {
  readonly actorId: string
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly creature: CreatureInstance
  /**
   * 은신 해제 뒤의 행위자 flags. 관찰자 통지의 투명 판정에도 쓴다 — 주문이 걸리기 전에 합성한 값이라
   * 은둔법이 걸리는 그 대화는 관찰자가 본다.
   */
  readonly flags: string
  readonly now: number
}

/** 응답 뒤 행동의 결과. `actor`는 본인, `seen`은 관찰자에게 싣고, 없으면 키를 싣지 않는다. */
interface ActionResult {
  readonly changes: readonly ServerEvent[]
  readonly actor?: TalkActorAction
  readonly seen?: TalkSeenAction
  /** `talk:replied` 뒤에 붙일 본인 이벤트. */
  readonly trailing?: readonly ServerEvent[]
  /** 관찰자 통지 바로 뒤에 부를 은둔법 concealed 방송. */
  readonly afterObserved?: () => void
  /** 응답을 보낸 뒤 부를 처리 — 주문에 죽은 플레이어의 사망 처리나 대화 축지법의 이동이다. */
  readonly afterResponse?: () => void
}

const NO_ACTION: ActionResult = { changes: [] }

/** 공격 — 적 목록에 넣는다(:903-908). */
function attack({ creature, actorId }: TalkScene): ActionResult {
  registerEnemy(creature, actorId)
  return { changes: [], actor: { kind: 'attack' }, seen: { kind: 'attack' } }
}

/** 사회 행동 계획 → 본인·관찰자 표시. 대상이 없으면 본인도 방 전체 줄을 본다(action.c `broadcast_rom(-1)`). */
function toSocialResult(plan: SocialPlan): ActionResult {
  if (plan.kind === 'none') return NO_ACTION
  const targeted = plan.kind === 'targeted'
  const modifier = targeted || plan.modifier === undefined ? {} : { modifier: plan.modifier }
  const base = { kind: 'social' as const, verb: plan.verb }
  return {
    changes: [],
    actor: { ...base, perspective: targeted ? 'target' : 'observer', ...modifier },
    seen: { ...base, targeted, ...modifier },
  }
}

function socialize({ creature, live, flags }: TalkScene, action: SocialAction): ActionResult {
  return toSocialResult(
    planSocial({
      creatureFlags: creature.flags,
      verb: action.verb,
      targetPlayer: action.targetPlayer,
      playerFlags: flags,
      playerClass: live.character.class,
    }),
  )
}

/** 주기(:970-1009) — 거부는 본인만 본다. 소유 문서 검증에 실패하면 로그를 남기고 undefined다. */
function give(deps: TalkHandlerDeps, scene: TalkScene, objectId: number): ActionResult | undefined {
  const { actorId, live, room, creature, flags, now } = scene
  const outcome = judgeGive({
    template: deps.objectTemplates.get(objectId),
    carrier: carryState(live, flags),
    rng: deps.rng,
    isQuestDone: (questnum) => isQuestCompleted(live.character, questnum),
  })
  if (outcome.kind !== 'give') {
    return { changes: [], actor: { kind: 'giveRefused', reason: GIVE_REFUSALS[outcome.kind] } }
  }

  // 원본 `load_obj` 결과를 그대로 주므로 플래그 전이는 항등이다(교환 선례).
  const item = { ...outcome.item, contains: [] }
  const converted = toOwnedObject(item, actorId, deps.newObjectId(), purchaseTransition)
  if (!converted.ok) {
    const fields = { actorId, roomId: room.roomId, creature: creature.name, objectId }
    safeLogError(deps.logger)({ ...fields, err: converted.error }, '대화 주기 소유 문서 변환 실패')
    return undefined
  }

  const { doc } = converted
  const { inventory, added } = insertAllWithEvents(live.inventory, [doc])
  const given = { kind: 'given' as const, itemName: doc.name }
  const result = { changes: added, actor: given, seen: given }
  if (item.questnum <= 0) {
    deps.liveRegistry.register({ ...live, inventory })
    deps.markObjectDirty(doc)
    return result
  }
  // 준비가 던지면 라이브와 저장 표시는 그대로다.
  const quest = prepareQuestCompletion(deps, live.character, [item.questnum], now)
  const { character, experiences, stats } = quest
  commitQuestCompletion(deps, { live, character, inventory, addedDocs: [doc], deletedIds: [] }, now)
  return { ...result, trailing: [...questCompletedEvents('talk', experiences), stats] }
}

/** 주문(:928-968) — 실행기 결과를 행동 결과로 바꾼다. 소지품은 바뀌지 않는다. */
function castAction(deps: TalkHandlerDeps, scene: TalkScene, spellName: string): ActionResult {
  return { changes: [], ...executeTalkCast(deps, scene, spellName) }
}

/** 단계 4~6 — 적대 등록과 응답 뒤 행동. 주기 문서 변환 실패면 undefined다. */
function act(
  deps: TalkHandlerDeps,
  scene: TalkScene,
  outcome: TalkOutcome,
): ActionResult | undefined {
  if (outcome.kind === 'silent') return NO_ACTION
  if (outcome.kind !== 'reply') {
    if (outcome.hostile) registerEnemy(scene.creature, scene.actorId)
    return NO_ACTION
  }
  const { action } = outcome.entry
  switch (action?.kind) {
    case 'attack':
      return attack(scene)
    case 'social':
      return socialize(scene, action)
    case 'give':
      return give(deps, scene, action.objectId)
    case 'cast':
      return castAction(deps, scene, action.spell)
    case undefined:
      return NO_ACTION
  }
}

/** 판정 → 몬스터의 응답. 기본 문구가 비면 멍하니 바라본다(:837-839). */
function toReply(outcome: TalkOutcome): TalkRepliedEvent['reply'] {
  switch (outcome.kind) {
    case 'base':
      return outcome.text === null ? { kind: 'stare' } : { kind: 'said', text: outcome.text }
    case 'reply':
      return { kind: 'said', text: outcome.entry.response }
    case 'silent':
    case 'shrug':
      return { kind: outcome.kind }
  }
}

/** 단계 7 — 본인을 뺀 관찰자 통지(격리). 행위자 이름이 해석되지 않으면 생략한다(presence 방송기 관례). */
function notifyObservers(
  deps: TalkHandlerDeps,
  scene: TalkScene,
  keyword: string | null,
  reply: TalkRepliedEvent['reply'],
  seen: TalkSeenAction | undefined,
): void {
  if (reply.kind === 'silent') return
  const { actorId, room, creature } = scene
  const fields = { actorId, roomId: room.roomId, step: 'talkObserved' }
  isolateCall(safeLogError(deps.logger), fields, '대화 관찰자 통지 전송 실패 — 건너뛴다', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const observed: ServerEvent = {
      type: 'talk:observed',
      actor: { characterId: actorId, name },
      creatureName: creature.name,
      keyword,
      reply,
      ...(seen === undefined ? {} : { action: seen }),
    }
    const event = actorObservedForFlags(deps.resolveActorFlags, observed, actorId, scene.flags)
    deps.sendToRoom(room, event, new Set([actorId]))
  })
}

/** 대상 해석 결과 — 찾은 몬스터이거나 거부 사유다. */
type TargetResolution =
  | { readonly ok: true; readonly creature: CreatureInstance }
  | { readonly ok: false; readonly reason: 'not-found' | 'bad-payload' }

/**
 * 단계 1 — 대화할 몬스터를 이름(접두·서수)이나 `instanceId`(완전 일치)로 찾는다. 숨은 몬스터(`MHIDDN`)는
 * 이름으로만 찾히고 `instanceId`로는 찾히지 않는다. 그 밖의 가시성 게이트는 두 경로에 똑같이 적용한다.
 * 지목 필드가 없거나 둘 다 있으면 `bad-payload`다(스키마 refine이 막아 라이브 도달 불가).
 */
function resolveTalkTarget(room: RoomNode, command: TalkCommand, flags: string): TargetResolution {
  const selector = toRoomTargetSelector(command)
  if (selector === undefined) return { ok: false, reason: 'bad-payload' }
  const creature =
    selector.kind === 'instance'
      ? resolveRoomCreatureById(room, selector.instanceId, flags)
      : resolveRoomCreature(room, selector.query, flags, selector.ordinal)
  return creature === undefined ? { ok: false, reason: 'not-found' } : { ok: true, creature }
}

/** 단계 0~8 — 대화 한 건을 처리하고 본인에게 돌려줄 이벤트를 만든다. */
function talk(
  deps: TalkHandlerDeps,
  command: TalkCommand,
  actorId: string,
): HandlerResult | undefined {
  const scope = resolveLiveScope(deps, actorId, command.id)
  if (!scope.ok) return scope.error
  const { room } = scope
  const now = deps.now()
  const flags = composeCharacterFlags(scope.live.character, now)

  const resolved = resolveTalkTarget(room, command, flags)
  if (!resolved.ok) {
    return resolved.reason === 'bad-payload'
      ? makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
      : makeErrorEvent('rule_rejected', TALK_TEXT.notHere, command.id)
  }
  const { creature } = resolved

  const live = deps.releaseStealth(actorId) ?? scope.live
  const sceneFlags = live === scope.live ? flags : composeCharacterFlags(live.character, now)
  const scene = { actorId, live, room, creature, flags: sceneFlags, now }
  const keyword = command.keyword === undefined ? null : stripForbiddenChatChars(command.keyword)
  const entries = findTalkEntries(deps.corpus, creature)
  const outcome = judgeTalk({ creature, keyword, entries })

  const result = act(deps, scene, outcome)
  if (result === undefined) return makeErrorEvent('internal', TALK_INTERNAL_MESSAGE, command.id)

  const reply = toReply(outcome)
  // MTALKS가 없으면 키워드를 줘도 기본 대화라 관찰자는 물어봄 줄을 보지 않는다(:826-827).
  notifyObservers(deps, scene, outcome.kind === 'base' ? null : keyword, reply, result.seen)
  result.afterObserved?.()
  const replied: ServerEvent = {
    type: 'talk:replied',
    creatureName: creature.name,
    reply,
    ...(result.actor === undefined ? {} : { action: result.actor }),
  }
  const events = [...result.changes, replied, ...(result.trailing ?? [])]
  const { afterResponse } = result
  if (afterResponse === undefined) return events
  // 사망 처리나 축지법의 이동은 응답을 먼저 보낸 뒤에 한다 — 돌려줄 이벤트가 남지 않는다.
  pushThenRun(
    deps,
    actorId,
    events,
    afterResponse,
    '대화 주문 응답 송신 실패 — 사망·이동 처리는 계속',
  )
  return undefined
}

/** `talk:ask` 핸들러 — `CommandHandler`에 맞고, 반환만 `HandlerResult`로 좁힌다. */
type TalkHandler = (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined

/** `talk:ask` 핸들러 팩토리. */
export function createTalkHandler(deps: TalkHandlerDeps): TalkHandler {
  return (command, actor) =>
    // 라우터는 talk:ask에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    command.type === 'talk:ask' ? talk(deps, command, actor.characterId) : undefined
}
