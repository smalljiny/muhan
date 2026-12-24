import type { ClientCommand, CreatureInstance, RoomNode, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { giveMoney } from '../../economy/moneyService.js'
import { GIVE_TEXT, judgeGiveGold, type GiveGoldOutcome } from '../../items/give.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isInvisibleTo } from '../../world/occupantVisibility.js'
import type { ActorContext } from '../actorContext.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { nameOf, type GiveHandlerDeps } from '../giveDeps.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'

/**
 * `item:giveGold{amount, recipient, recipientOrdinal?, id?}` — 같은 방 사람이나 몬스터에게 금화를 준다
 * (오라클 `give_money`, `legacy/muhan/src/command8.c:143-193`, item-give-command 스펙 §3.3).
 *
 * ## 처리 순서(스펙 §3.3 금화 표 0~7)
 * 0. narrow → `resolveLiveScope`(라이브·방 없으면 `error{internal}`).
 * 1. `amount > gold` → "당신은 그만큼의 돈을 가지고 있지 않습니다."(:160-163) — 받는 쪽을 찾기 전이다.
 * 2. `resolveRoomPlayer`가 없거나 본인이면 같은 질의·서수로 `resolveRoomCreature`(:165-177, D5). 둘 다 없으면
 *    "그런 사람은 여기 없어요!"
 * 3. 받는 쪽 가산이 `isAddableAmount` 밖 → `<이름>은/는 더이상 가질 수 없습니다.`(포트 전용, D9).
 * 4a. 사람: `giveMoney` → 두 스탯 이벤트를 상태 변경 전에 만든 뒤 두 register → `markCharacterDirty(받는 사람)` →
 *     `markCharacterDirtyRelocating(주는 사람)`("더하는 쪽 먼저, 빠지는 쪽 꼬리 이동", D8).
 * 4b. 몬스터: 주는 사람 register → `creature.gold`에 in-place로 더한다(같은 객체 참조 유지 — 전투·적대 목록이
 *     잡은 참조를 끊지 않는다, D10) → `markCharacterDirtyRelocating(주는 사람)`. 몬스터는 영속하지 않고 더한
 *     금화는 처치 드롭(`deathDistribution`)으로 돌아온다.
 * 5. (사람) 받는 사람 `item:received{giverName|null, amount}` → `character:stats`(:188-189, D17).
 * 6. 관찰자 `item:giveObserved` — 사람이면 받는 사람을 `alsoExclude`·`subjectIds`에 넣는다(:190-191, D13).
 * 7. 본인 반환 `[item:given, character:stats]`(:186).
 *
 * 은신은 어떤 결과에도 풀지 않는다 — `give_money`에는 해제가 없다(D6). 거부는 원문 `error{rule_rejected}`
 * 1개이고 상태를 바꾸지 않는다.
 */

type GiveGoldCommand = Extract<ClientCommand, { type: 'item:giveGold' }>

/** 받는 쪽 — 같은 방 사람(라이브 엔트리) 또는 몬스터 인스턴스(라이브 참조). */
type GoldRecipient =
  | { readonly kind: 'player'; readonly live: LiveCharacter; readonly name: string }
  | { readonly kind: 'creature'; readonly creature: CreatureInstance; readonly name: string }

/** 게이트를 모두 통과한 금화 주기 — 성공 처리 입력. */
interface GiveGoldPlan {
  readonly giver: LiveCharacter
  readonly giverName: string
  readonly recipient: GoldRecipient
  readonly room: RoomNode
  readonly amount: number
}

type Judged =
  | { readonly ok: false; readonly error: ServerEvent }
  | { readonly ok: true; readonly plan: GiveGoldPlan }

const ruleRejected = (message: string, command: GiveGoldCommand): Judged => ({
  ok: false,
  error: makeErrorEvent('rule_rejected', message, command.id),
})

/** 판정 거부 → 원문 문구. 한도 문구는 받는 쪽 이름이 들어간다(받는 쪽이 정해진 뒤에만 나온다). */
function rejectMessage(kind: Exclude<GiveGoldOutcome['kind'], 'give'>, name: string): string {
  switch (kind) {
    case 'negative':
      return GIVE_TEXT.negativeAmount
    case 'insufficient':
      return GIVE_TEXT.insufficientGold
    case 'overflow':
      return GIVE_TEXT.cannotCarry(name)
  }
}

/** 단계 2 — 사람(본인 제외)을 먼저, 없으면 같은 질의·서수로 몬스터. `undefined`면 받는 쪽 없음. */
function resolveRecipient(
  deps: GiveHandlerDeps,
  command: GiveGoldCommand,
  room: RoomNode,
  giverId: string,
  flags: string,
): GoldRecipient | 'missing-live' | undefined {
  const observer = { characterId: giverId, flags }
  const playerId = deps.resolveRoomPlayer(
    room,
    command.recipient,
    observer,
    command.recipientOrdinal,
  )
  if (playerId !== undefined && playerId !== giverId) {
    const live = deps.liveRegistry.get(playerId)
    if (live === undefined) return 'missing-live'
    return { kind: 'player', live, name: nameOf(deps, live) }
  }
  const creature = deps.resolveRoomCreature(
    room,
    command.recipient,
    flags,
    command.recipientOrdinal,
  )
  if (creature === undefined) return undefined
  return { kind: 'creature', creature, name: creature.name }
}

const recipientGoldOf = (recipient: GoldRecipient): number =>
  recipient.kind === 'player' ? recipient.live.character.gold : recipient.creature.gold

/** 단계 0~3 — 거부·조립 오류면 응답할 error 이벤트, 통과면 성공 처리 입력. 부수 효과 없음. */
function judgeGold(deps: GiveHandlerDeps, command: GiveGoldCommand, giverId: string): Judged {
  const scope = resolveLiveScope(deps, giverId, command.id)
  if (!scope.ok) return { ok: false, error: scope.error }
  const { live, room } = scope
  const gold = live.character.gold

  const first = judgeGiveGold({ gold, amount: command.amount })
  // recipientGold 없이 부르면 overflow는 나올 수 없다 — 나오면 판정 계약 위반이라 이름 없는 한도 문구를 내지 않는다.
  if (first.kind === 'overflow')
    return { ok: false, error: makeErrorEvent('internal', '금화 판정 오류', command.id) }
  if (first.kind !== 'give') return ruleRejected(rejectMessage(first.kind, ''), command)

  const flags = composeCharacterFlags(live.character, deps.now())
  const recipient = resolveRecipient(deps, command, room, giverId, flags)
  if (recipient === undefined) return ruleRejected(GIVE_TEXT.noSuchPerson, command)
  if (recipient === 'missing-live') {
    return {
      ok: false,
      error: makeErrorEvent('internal', '받는 사람 라이브 상태를 찾을 수 없습니다', command.id),
    }
  }

  const outcome = judgeGiveGold({
    gold,
    amount: command.amount,
    recipientGold: recipientGoldOf(recipient),
  })
  if (outcome.kind !== 'give')
    return ruleRejected(rejectMessage(outcome.kind, recipient.name), command)

  return {
    ok: true,
    plan: {
      giver: live,
      giverName: nameOf(deps, live),
      recipient,
      room,
      amount: outcome.amount,
    },
  }
}

/** 단계 4~5 — 두 금화 이동·마킹과 받는 사람 통지. 본인 스탯 이벤트를 돌려준다. */
function commitGold(deps: GiveHandlerDeps, plan: GiveGoldPlan): ServerEvent {
  const { giver, recipient, amount } = plan
  const now = deps.now()
  const moved = giveMoney(giver.character.gold, recipientGoldOf(recipient), amount)
  const giverCharacter = { ...giver.character, gold: moved.fromGoldAfter }
  // 상태를 바꾸기 전에 스탯 이벤트를 만든다 — 파생이 던져도 레지스트리가 바뀌지 않게 한다(item:dropGold 선례).
  const giverStats = characterStatsEvent(giverCharacter, now)

  if (recipient.kind === 'creature') {
    deps.liveRegistry.register({ ...giver, character: giverCharacter })
    recipient.creature.gold = moved.toGoldAfter
    deps.markCharacterDirtyRelocating(giverCharacter._id, giverCharacter)
    return giverStats
  }

  const recipientCharacter = { ...recipient.live.character, gold: moved.toGoldAfter }
  const recipientStats = characterStatsEvent(recipientCharacter, now)
  deps.liveRegistry.register({ ...giver, character: giverCharacter })
  deps.liveRegistry.register({ ...recipient.live, character: recipientCharacter })
  deps.markCharacterDirty(recipientCharacter._id, recipientCharacter)
  deps.markCharacterDirtyRelocating(giverCharacter._id, giverCharacter)

  notifyRecipient(deps, giverCharacter._id, recipientCharacter._id, [
    { type: 'item:received', giverName: plan.giverName, itemName: null, amount },
    recipientStats,
  ])
  return giverStats
}

/** 받는 사람 개별 전송 — 받는 사람이 못 보는 투명한 주는 사람은 `giverName: null`로 가린다(D17). */
function notifyRecipient(
  deps: GiveHandlerDeps,
  giverId: string,
  recipientId: string,
  events: readonly [ServerEvent & { type: 'item:received' }, ServerEvent],
): void {
  const hiddenGiver = isInvisibleTo(
    deps.resolveActorFlags(giverId),
    deps.resolveActorFlags(recipientId),
    giverId,
    recipientId,
  )
  const [received, stats] = events
  const toRecipient = [hiddenGiver ? { ...received, giverName: null } : received, stats]
  isolateCall(
    safeLogError(deps.logger),
    { giverId, recipientId, step: 'receivedGold' },
    '줘 금화 받는 사람 통지 전송 실패 — 건너뛴다',
    () => {
      for (const event of toRecipient) deps.sendToCharacter(recipientId, event)
    },
  )
}

/** 단계 6~7 — 관찰자 통지와 본인 응답. */
function notifyGold(
  deps: GiveHandlerDeps,
  plan: GiveGoldPlan,
  giverStats: ServerEvent,
): HandlerResult {
  const giverId = plan.giver.character._id
  const { recipient, amount } = plan
  const recipientKind = recipient.kind
  const recipientName = recipient.name
  const others = recipient.kind === 'player' ? [recipient.live.character._id] : []

  broadcastToObservers(deps, plan.room, giverId, {
    observed: (giverName) => ({
      type: 'item:giveObserved',
      giverName,
      recipientName,
      recipientKind,
      itemName: null,
      amount,
    }),
    killed: false,
    logFields: { giverId, recipientKind },
    alsoExclude: others,
    subjectIds: others,
  })

  return [{ type: 'item:given', recipientName, recipientKind, itemName: null, amount }, giverStats]
}

/** `item:giveGold` 핸들러 팩토리 — 판정은 `judgeGold`, 성공 처리는 `commitGold`·`notifyGold`가 맡는다. */
export function createGiveGoldHandler(deps: GiveHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 item:giveGold에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'item:giveGold') return undefined
    const judged = judgeGold(deps, command, actor.characterId)
    if (!judged.ok) return judged.error
    const giverStats = commitGold(deps, judged.plan)
    return notifyGold(deps, judged.plan, giverStats)
  }
}
