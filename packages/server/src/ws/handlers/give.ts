import type { ClientCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { resolveUnwornTarget } from '../../items/drop.js'
import { GIVE_TEXT, judgeGiveObject, type GiveObjectOutcome } from '../../items/give.js'
import { insertByInventoryOrder } from '../../items/inventoryOrder.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isInvisibleTo } from '../../world/occupantVisibility.js'
import type { ActorContext } from '../actorContext.js'
import type { GiveHandlerDeps } from '../giveDeps.js'
import { toInventoryItemView } from '../inventoryView.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import type { CommandHandler } from '../router.js'
import { makeErrorEvent } from '../serverEvent.js'
import {
  isStorableObject,
  resolveLiveScope,
  withoutObject,
  type HandlerResult,
} from './itemHandlerCommon.js'

/**
 * `item:give{target, ordinal?, recipient, recipientOrdinal?, id?}` — 같은 방 사람에게 미착용 소지품 하나를 준다
 * (오라클 `give`, `legacy/muhan/src/command8.c:28-134`, item-give-command 스펙 §3.3).
 *
 * ## 처리 순서(스펙 §3.3 표 0~11)
 * 0. narrow → `resolveLiveScope`(라이브·방 없으면 `error{internal}`).
 * 1. `resolveUnwornTarget` 없음 → "당신은 그런것을 갖고 있지 않습니다."(:53-59)
 * 2. `releaseStealth` — 이후 단계는 해제된 엔트리를 쓴다. 뒤에서 거부돼도 풀린 채다(:61, D6).
 * 3. `resolveRoomPlayer` 없음 → "그런 사람은 여기 없어요!" 몬스터는 찾지 않는다 — 원본도 몬스터를 찾으면 같은
 *    문구로 거부하므로 관찰 결과가 같다(:63-84, D5).
 * 4. 받는 사람 = 본인 → "자신에게는 물건을 줄 수 없습니다."(:77-80)
 * 5. 받는 사람 라이브 엔트리 없음 → `error{internal}`(리졸버가 라이브 이름으로 후보를 세워 도달 불가).
 * 6. `judgeGiveObject` — 임무 → 이벤트 → 내용물 → 소지 한도(받는 사람 flags로 `carryState`, :86-117).
 * 7. owner 교체 문서를 `objectSchema`로 검증(실패 → `error{internal}`, 아무것도 바꾸지 않음 — 은행 선례).
 * 8. 한 동기 블록: 주는 사람 register → 받는 사람 register → `markObjectDirty(교체 문서)` 1회(D7). 캐릭터는
 *    마킹하지 않는다 — 인벤은 `object.owner`에서 파생되고 owner 교체는 문서 한 건 write라 중간 상태가 없다.
 * 9. 받는 사람 `inventory:added{item, index}` → `item:received{giverName|null}`(:128, D17).
 * 10. 관찰자 `item:giveObserved` — 두 사람 제외, 투명 당사자를 못 보는 관찰자는 건너뜀(:129-130, D13·D17).
 * 11. 본인 반환 `[inventory:removed{ids}, item:given]`(:127).
 *
 * 거부는 원문 `error{rule_rejected}` 1개이고 2단계(은신 해제) 밖의 상태를 바꾸지 않는다.
 *
 * ## 플래그
 * 주는 사람 flags는 명령당 한 번 `composeCharacterFlags(live.character, now)`로 합성해 소지품 지목(OINVIS·PDINVI)과
 * 방 사람 리졸버 관찰자에 같이 쓴다. 받는 사람 소지 상태는 받는 사람 flags(`resolveActorFlags`, 라이브 합성)로 본다.
 */

type GiveCommand = Extract<ClientCommand, { type: 'item:give' }>
type GiveReject = Exclude<GiveObjectOutcome['kind'], 'give'>

/** 판정 거부 → 원문 문구(`GIVE_TEXT`). 한도 문구는 받는 사람 이름이 들어간다. */
function rejectMessage(kind: GiveReject, recipientName: string): string {
  switch (kind) {
    case 'quest':
      return GIVE_TEXT.quest
    case 'event':
      return GIVE_TEXT.event
    case 'contents-quest':
      return GIVE_TEXT.contentsQuest
    case 'contents-event':
      return GIVE_TEXT.contentsEvent
    case 'too-heavy':
      return GIVE_TEXT.cannotCarry(recipientName)
  }
}

/** 게이트를 모두 통과한 주기 — 성공 처리 입력. */
interface GivePlan {
  readonly giver: LiveCharacter
  readonly recipient: LiveCharacter
  readonly room: RoomNode
  readonly object: ObjectInstance
  /** owner를 받는 사람으로 바꾼, 검증을 통과한 문서. */
  readonly doc: ObjectInstance
  readonly giverName: string
  readonly recipientName: string
}

/** 이름 해석 — 방 뷰와 같은 리졸버, 미해석이면 라이브 문서 이름으로 폴백한다(이벤트 이름은 빈 문자열 불가). */
export function nameOf(deps: GiveHandlerDeps, live: LiveCharacter): string {
  const name = deps.resolveCharacterName(live.character._id)
  return name === undefined || name === '' ? live.character.name : name
}

const ruleRejected = (message: string, command: GiveCommand): ServerEvent =>
  makeErrorEvent('rule_rejected', message, command.id)

/** 단계 0~7 — 거부·조립 오류면 응답할 error 이벤트, 통과면 성공 처리 입력. 은신 해제 외 부수 효과 없음. */
function judgeGive(
  deps: GiveHandlerDeps,
  command: GiveCommand,
  giverId: string,
):
  | { readonly ok: false; readonly error: ServerEvent }
  | { readonly ok: true; readonly plan: GivePlan } {
  const scope = resolveLiveScope(deps, giverId, command.id)
  if (!scope.ok) return { ok: false, error: scope.error }
  const { live, room } = scope
  const flags = composeCharacterFlags(live.character, deps.now())

  const query =
    command.ordinal === undefined
      ? { kind: 'name' as const, query: command.target }
      : { kind: 'name' as const, query: command.target, ordinal: command.ordinal }
  const object = resolveUnwornTarget(live.inventory, query, flags)
  if (object === undefined) return { ok: false, error: ruleRejected(GIVE_TEXT.notCarried, command) }

  const giver = deps.releaseStealth(giverId) ?? live

  const observer = { characterId: giverId, flags }
  const recipientId = deps.resolveRoomPlayer(
    room,
    command.recipient,
    observer,
    command.recipientOrdinal,
  )
  if (recipientId === undefined)
    return { ok: false, error: ruleRejected(GIVE_TEXT.noSuchPerson, command) }
  if (recipientId === giverId) return { ok: false, error: ruleRejected(GIVE_TEXT.self, command) }
  const recipient = deps.liveRegistry.get(recipientId)
  if (recipient === undefined) {
    return {
      ok: false,
      error: makeErrorEvent('internal', '받는 사람 라이브 상태를 찾을 수 없습니다', command.id),
    }
  }

  const recipientName = nameOf(deps, recipient)
  const outcome = judgeGiveObject({
    object,
    giverClass: giver.character.class,
    recipientCarrier: { live: recipient, flags: deps.resolveActorFlags(recipientId) },
  })
  if (outcome.kind !== 'give') {
    return { ok: false, error: ruleRejected(rejectMessage(outcome.kind, recipientName), command) }
  }

  const doc: ObjectInstance = { ...object, owner: { type: 'character', id: recipientId } }
  const context = { actorId: giverId, roomId: room.roomId }
  if (!isStorableObject(deps.logger, doc, context, '줘 문서 검증 실패')) {
    return { ok: false, error: makeErrorEvent('internal', '물건을 건네지 못했습니다', command.id) }
  }
  return {
    ok: true,
    plan: { giver, recipient, room, object, doc, giverName: nameOf(deps, giver), recipientName },
  }
}

/** 단계 8 — 두 엔트리 교체와 objects 문서 마킹 1회. 받는 사람 인벤에 넣은 위치를 돌려준다. */
function commitGive(deps: GiveHandlerDeps, plan: GivePlan): number {
  const { giver, recipient, object, doc } = plan
  const inserted = insertByInventoryOrder<ObjectInstance>(recipient.inventory, doc)
  deps.liveRegistry.register({ ...giver, inventory: withoutObject(giver.inventory, object) })
  deps.liveRegistry.register({ ...recipient, inventory: inserted.inventory })
  deps.markObjectDirty(doc)
  return inserted.index
}

/** 단계 9~11 — 받는 사람·관찰자 통지와 본인 응답. */
function notifyGive(deps: GiveHandlerDeps, plan: GivePlan, index: number): HandlerResult {
  const giverId = plan.giver.character._id
  const recipientId = plan.recipient.character._id
  const itemName = plan.object.name

  // 원본 print(crt_ptr->fd, "%M…")는 받는 사람이 못 보는 투명한 주는 사람을 "누군가"로 가린다(D17).
  const hiddenGiver = isInvisibleTo(
    deps.resolveActorFlags(giverId),
    deps.resolveActorFlags(recipientId),
    giverId,
    recipientId,
  )
  const toRecipient: ServerEvent[] = [
    { type: 'inventory:added', item: toInventoryItemView(plan.doc), index },
    {
      type: 'item:received',
      giverName: hiddenGiver ? null : plan.giverName,
      itemName,
      amount: null,
    },
  ]
  const logError = safeLogError(deps.logger)
  isolateCall(
    logError,
    { giverId, recipientId, step: 'received' },
    '줘 받는 사람 통지 전송 실패 — 건너뛴다',
    () => {
      for (const event of toRecipient) deps.sendToCharacter(recipientId, event)
    },
  )

  const recipientName = plan.recipientName
  broadcastToObservers(deps, plan.room, giverId, {
    observed: (giverName) => ({
      type: 'item:giveObserved',
      giverName,
      recipientName,
      recipientKind: 'player',
      itemName,
      amount: null,
    }),
    killed: false,
    logFields: { giverId, recipientId },
    alsoExclude: [recipientId],
    subjectIds: [recipientId],
  })

  return [
    { type: 'inventory:removed', ids: [plan.object._id] },
    { type: 'item:given', recipientName, recipientKind: 'player', itemName, amount: null },
  ]
}

/** `item:give` 핸들러 팩토리 — 판정은 `judgeGive`, 성공 처리는 `commitGive`·`notifyGive`가 맡는다. */
export function createGiveHandler(deps: GiveHandlerDeps): CommandHandler {
  return (command: ClientCommand, actor: ActorContext): HandlerResult | undefined => {
    // 라우터는 item:give에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'item:give') return undefined
    const judged = judgeGive(deps, command, actor.characterId)
    if (!judged.ok) return judged.error
    const index = commitGive(deps, judged.plan)
    return notifyGive(deps, judged.plan, index)
  }
}
