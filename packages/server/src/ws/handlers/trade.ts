import {
  TRADE_TEXT,
  type ClientCommand,
  type ObjectInstance,
  type OwnedObject,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { resolveUnwornTarget } from '../../items/drop.js'
import { purchaseTransition } from '../../items/flagTransitions.js'
import { insertByInventoryOrder } from '../../items/inventoryOrder.js'
import { instantiateObjectTemplate, type ObjectTemplate } from '../../items/objectTemplate.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import { isTrader, judgeTrade, type TradeOutcome } from '../../items/trade.js'
import { isQuestCompleted } from '../../quest/quests.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { resolveRoomCreature } from '../../world/roomTargetResolvers.js'
import type { ActorContext } from '../actorContext.js'
import { toInventoryItemView } from '../inventoryView.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor } from '../observerBroadcast.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { TradeHandlerDeps } from '../tradeDeps.js'
import { resolveLiveScope, withoutObject, type HandlerResult } from './itemHandlerCommon.js'
import {
  commitQuestCompletion,
  prepareQuestCompletion,
  questCompletedEvents,
  type PreparedQuestCompletion,
} from './questCommit.js'

/**
 * `item:trade{target, ordinal?, trader, traderOrdinal?, id?}` — 같은 방 교역 몬스터에게 미착용 소지품 하나를 내고
 * 짝 보상을 받는다(오라클 `trade`, `legacy/muhan/src/command10.c:664-790`, item-trade-command 스펙 §3.5).
 *
 * ## 처리 순서(스펙 §3.5 표 0~8)
 * 0. narrow → `now` → `resolveLiveScope`(라이브·방 없으면 `error{internal}`) → 행위자 flags 1회 합성.
 * 1. `resolveRoomCreature` 없음 → `notHere`. 사람은 찾지 않는다(:687-693).
 * 2. `isTrader` 아님 → `notTrader`. 아이템 해석보다 먼저다(:695-699).
 * 3. `resolveUnwornTarget` 없음 → `notCarried`(:701-707).
 * 4. `judgeTrade` 나머지 거부(:709-761). 보상 템플릿이 없으면 로그 + `error{internal}`(D7).
 * 5. 보상이 있으면 새 소유 문서를 만들어 검증한다. 실패하면 로그 + `error{internal}`이고 아무것도 바꾸지 않는다.
 *    임무 보상이면 완료 문서도 여기서 준비한다 — 던져도 바뀐 상태가 없다.
 * 6. 한 동기 블록: register → `markObjectDirty(보상)` → `markObjectDeleted(내놓은)`(더하는 쪽 먼저, D6).
 *    캐릭터는 임무 보상일 때만 보상과 툼스톤 사이에 마킹한다(`questCommit.ts`). 일반 교환은 캐릭터 문서가 바뀌지
 *    않아 마킹하지 않는다 — 소지품은 `object.owner`에서 파생된다.
 * 7. 관찰자 `item:tradeObserved` — 본인 제외, 투명 행위자를 못 보는 관찰자는 건너뜀(:753·:771, D13).
 * 8. 본인 반환 `[inventory:removed, inventory:added(보상 있을 때), item:traded]`(:750-752·:767-770).
 *    임무 보상이면 뒤에 `quest:completed`·`character:stats`를 싣는다(:777-785).
 *
 * 은신 해제·대기·무게·개수 판정이 없다(D10). 내놓은 아이템은 몬스터에게 넘기지 않고 사라진다(:763).
 */

type TradeCommand = Extract<ClientCommand, { type: 'item:trade' }>
type TradeReject = Exclude<TradeOutcome['kind'], 'no-reward' | 'reward-missing' | 'reward'>

/** 판정 거부 → 원문 문구. `Record`가 거부 사유 누락을 컴파일에서 막는다. */
const REJECT_MESSAGES: Record<TradeReject, (traderName: string) => string> = {
  'not-trader': TRADE_TEXT.notTrader,
  named: () => TRADE_TEXT.named,
  'no-stock': TRADE_TEXT.noStock,
  'not-wanted': TRADE_TEXT.notWanted,
  'quest-reward': () => TRADE_TEXT.questReward,
}

/** 보상을 만들 수 없을 때(데이터 오류) 본인에게 보내는 내부 오류 문구. */
const TRADE_INTERNAL_MESSAGE = '교환을 처리할 수 없습니다'

/** 게이트를 모두 통과한 교환 — 성공 처리 입력. */
interface TradePlan {
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly traderName: string
  readonly object: ObjectInstance
  /** 검증을 통과한 보상 새 문서. 줄 것이 없으면 undefined(T10). */
  readonly reward: OwnedObject | undefined
  /** 임무 보상일 때만 — 아직 반영하지 않은 완료 문서와 응답 값. */
  readonly quest: PreparedQuestCompletion | undefined
  /** 판정에 쓴 시각 — 확정이 같은 값을 쓴다. */
  readonly now: number
}

type Judged =
  | { readonly ok: false; readonly error: ServerEvent }
  | { readonly ok: true; readonly plan: TradePlan }

const ruleRejected = (message: string, command: TradeCommand): Judged => ({
  ok: false,
  error: makeErrorEvent('rule_rejected', message, command.id),
})

/** 데이터 오류 — 로그 1건을 남기고 `error{internal}`로 답한다. */
function internalError(
  deps: TradeHandlerDeps,
  command: TradeCommand,
  fields: Record<string, unknown>,
  logMessage: string,
): Judged {
  safeLogError(deps.logger)(fields, logMessage)
  return { ok: false, error: makeErrorEvent('internal', TRADE_INTERNAL_MESSAGE, command.id) }
}

/** 보상 템플릿 → 행위자 소유의 새 문서. 원본 `load_obj` 결과를 그대로 주므로 플래그 전이는 항등이다. */
function createReward(deps: TradeHandlerDeps, template: ObjectTemplate, actorId: string) {
  const item = instantiateObjectTemplate(template, `trade:${String(template.objnum)}`)
  return toOwnedObject({ ...item, contains: [] }, actorId, deps.newObjectId(), purchaseTransition)
}

/** 단계 0~5 — 거부·오류면 응답할 error 이벤트, 통과면 성공 처리 입력. 상태를 바꾸지 않는다. */
function judge(deps: TradeHandlerDeps, command: TradeCommand, actorId: string): Judged {
  const now = deps.now()
  const scope = resolveLiveScope(deps, actorId, command.id)
  if (!scope.ok) return { ok: false, error: scope.error }
  const { live, room } = scope
  const flags = composeCharacterFlags(live.character, now)

  const creature = resolveRoomCreature(room, command.trader, flags, command.traderOrdinal)
  if (creature === undefined) return ruleRejected(TRADE_TEXT.notHere, command)
  const traderName = creature.name
  if (!isTrader(creature)) return ruleRejected(REJECT_MESSAGES['not-trader'](traderName), command)

  const query =
    command.ordinal === undefined
      ? { kind: 'name' as const, query: command.target }
      : { kind: 'name' as const, query: command.target, ordinal: command.ordinal }
  const object = resolveUnwornTarget(live.inventory, query, flags)
  if (object === undefined) return ruleRejected(TRADE_TEXT.notCarried, command)

  const plan = { live, room, traderName, object, reward: undefined, quest: undefined, now }
  const outcome = judgeTrade({
    creature,
    object,
    templates: deps.objectTemplates,
    isQuestDone: (questnum) => isQuestCompleted(live.character, questnum),
  })
  if (outcome.kind === 'no-reward') return { ok: true, plan }

  const fields = { actorId, roomId: room.roomId, trader: traderName }
  if (outcome.kind === 'reward-missing') {
    const { rewardObjnum } = outcome
    return internalError(deps, command, { ...fields, rewardObjnum }, '교환 보상 템플릿 없음')
  }
  if (outcome.kind !== 'reward') {
    return ruleRejected(REJECT_MESSAGES[outcome.kind](traderName), command)
  }

  const converted = createReward(deps, outcome.template, actorId)
  if (!converted.ok) {
    const failure = { ...fields, err: converted.error, rewardObjnum: outcome.template.objnum }
    return internalError(deps, command, failure, '교환 보상 소유 문서 변환 실패')
  }
  const { questnum } = outcome.template
  const quest =
    questnum > 0 ? prepareQuestCompletion(deps, live.character, [questnum], now) : undefined
  return { ok: true, plan: { ...plan, reward: converted.doc, quest } }
}

/** 단계 6 — 소지품 교체와 마킹을 한 동기 블록에서 한다. 소지품 변경 이벤트를 돌려준다. */
function commit(deps: TradeHandlerDeps, plan: TradePlan): readonly ServerEvent[] {
  const { live, object, reward, quest, now } = plan
  const removed: ServerEvent = { type: 'inventory:removed', ids: [object._id] }
  const remaining = withoutObject(live.inventory, object)
  if (reward === undefined) {
    deps.liveRegistry.register({ ...live, inventory: remaining })
    deps.markObjectDeleted(object._id)
    return [removed]
  }
  const { inventory, index } = insertByInventoryOrder<ObjectInstance>(remaining, reward)
  const added: ServerEvent = { type: 'inventory:added', item: toInventoryItemView(reward), index }
  if (quest !== undefined) {
    const { character } = quest
    const deletedIds = [object._id]
    commitQuestCompletion(
      deps,
      { live, character, inventory, addedDocs: [reward], deletedIds },
      now,
    )
    return [removed, added]
  }
  deps.liveRegistry.register({ ...live, inventory })
  // 더하는 쪽(보상) 먼저, 지우는 쪽(내놓은 아이템 툼스톤) 나중 — 이 명령 하나의 write 사이에서 중단돼도 아이템이
  // 사라지지 않는다(D6). 같은 flush의 연쇄 교환은 save-policy 보장 범위 밖의 잔여 위험이다.
  deps.markObjectDirty(reward)
  deps.markObjectDeleted(object._id)
  return [removed, added]
}

/** 단계 7 — 본인을 뺀 관찰자 통지(격리). 행위자 이름이 해석되지 않으면 생략한다(presence 방송기 관례). */
function notifyObservers(deps: TradeHandlerDeps, plan: TradePlan, actorId: string): void {
  const { room, traderName, object } = plan
  const fields = { actorId, roomId: room.roomId, step: 'tradeObserved' }
  isolateCall(safeLogError(deps.logger), fields, '교환 관찰자 통지 전송 실패 — 건너뛴다', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const observed: ServerEvent = {
      type: 'item:tradeObserved',
      actor: { characterId: actorId, name },
      traderName,
      itemName: object.name,
    }
    const event = actorObservedFor(deps.resolveActorFlags, observed, actorId)
    deps.sendToRoom(room, event, new Set([actorId]))
  })
}

/** `item:trade` 핸들러 팩토리 — 판정은 `judge`, 성공 처리는 `commit`·`notifyObservers`가 맡는다. */
export function createTradeHandler(deps: TradeHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 item:trade에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'item:trade') return undefined
    const judged = judge(deps, command, actor.characterId)
    if (!judged.ok) return judged.error
    const { traderName, object, reward, quest } = judged.plan
    const changes = commit(deps, judged.plan)
    notifyObservers(deps, judged.plan, actor.characterId)
    const rewardName = reward?.name ?? null
    const traded: ServerEvent = {
      type: 'item:traded',
      traderName,
      itemName: object.name,
      rewardName,
    }
    if (quest === undefined) return [...changes, traded]
    return [...changes, traded, ...questCompletedEvents('trade', quest.experiences), quest.stats]
  }
}
