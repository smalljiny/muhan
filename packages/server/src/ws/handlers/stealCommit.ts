import type { CreatureInstance, ItemInstance, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { registerEnemy } from '../../combat/enmity.js'
import { insertByInventoryOrder } from '../../items/inventoryOrder.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { stealTransition } from '../../world/peekSteal.js'
import { withLead } from '../invisibilityRelease.js'
import { toInventoryItemView } from '../inventoryView.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import type { PeekStealHandlerDeps } from '../peekStealDeps.js'
import { displayNameOf } from './peekStealTarget.js'
import { makeErrorEvent } from '../serverEvent.js'
import { isStorableObject, withoutObject, type HandlerResult } from './itemHandlerCommon.js'

/**
 * 훔쳐 성공·실패 처리(기준 문서 처리·영속 순서, command6.c:854-880) — 판정(대상·게이트·물건·굴림)은 훔쳐 핸들러가 끝내고
 * 넘긴다. 여기서는 물건 이동·영속 마킹·통지·본인 응답만 한다.
 *
 * ## 영속(PS8)
 * 두 성공 갈래 모두 objects 문서 한 건을 `markObjectDirty`로 1회 마킹한다. 캐릭터 문서는 소지품을 저장하지 않으므로
 * (인벤은 `object.owner`에서 파생) 캐릭터를 마킹하지 않는다. 실패할 수 있는 준비(문서 변환·검증)를 모두 끝낸 뒤
 * 한 동기 블록에서 상태를 바꾸고 마지막에 마킹한다.
 *
 * 무게·개수 한도를 보지 않고(원본 `add_obj_crt` 직행), 성향·경험치·LT_PLYKL을 바꾸지 않으며 굴림도 더 하지
 * 않는다(PS8).
 */

/** 처리 함수 공통 입력 — 방, 해제 뒤 행위자 엔트리, 응답 선두(투명 해제), 요청 id. */
export interface StealCommitBase {
  readonly room: RoomNode
  readonly thief: LiveCharacter
  /** 응답 맨 앞에 붙일 이벤트(`unveiledLead` 결과). 오류 응답에도 붙는다. */
  readonly lead: readonly ServerEvent[]
  readonly correlationId?: string | undefined
}

/** 훔칠 대상 — 방 몬스터 또는 방 사람(라이브 엔트리). */
export type StealVictim =
  | { readonly kind: 'creature'; readonly creature: CreatureInstance }
  | { readonly kind: 'player'; readonly live: LiveCharacter }

/** 상태를 바꾸기 전 준비 실패 응답 문구. */
const STEAL_FAILED_MESSAGE = '물건을 훔치지 못했습니다'

function internalError(base: StealCommitBase): HandlerResult {
  return withLead(base.lead, makeErrorEvent('internal', STEAL_FAILED_MESSAGE, base.correlationId))
}

/** 성공 본인 응답 `[선두?, world:stole{stolen}, inventory:added]`. */
function stolenResponse(
  base: StealCommitBase,
  victimKind: StealVictim['kind'],
  doc: ObjectInstance,
  index: number,
): HandlerResult {
  return withLead(base.lead, [
    { type: 'world:stole', outcome: 'stolen', victimKind, itemName: doc.name },
    { type: 'inventory:added', item: toInventoryItemView(doc), index },
  ])
}

/**
 * 몬스터 소지품 성공(M) — `toOwnedObject(item, 행위자, 새 _id, stealTransition)`로 새 소유 문서를 만든 뒤, 몬스터
 * 소지품 배열에서 그 인스턴스를 **제자리 splice**한다(라이브 가변 필드 — 배열을 바꿔 끼우면 다른 모듈이 쥔 참조가
 * 끊긴다). 행위자는 새 엔트리로 교체하고 문서를 1회 마킹한다. 인스턴스가 배열에 없거나 변환이 실패하면 로그를 남기고
 * `error{internal}` — 몬스터 소지품·인벤·마킹은 그대로다(줍기 `pickUpObject` 선례).
 */
export function commitStealFromCreature(
  deps: PeekStealHandlerDeps,
  input: StealCommitBase & { readonly creature: CreatureInstance; readonly item: ItemInstance },
): HandlerResult {
  const { creature, item, thief } = input
  const thiefId = thief.character._id
  const logError = safeLogError(deps.logger)
  const at = creature.inventory.indexOf(item)
  if (at < 0) {
    logError(
      { actorId: thiefId, creatureId: creature.instanceId },
      '훔칠 물건이 몬스터 소지품에 없음',
    )
    return internalError(input)
  }
  const converted = toOwnedObject(item, thiefId, deps.newObjectId(), stealTransition)
  if (!converted.ok) {
    logError(
      { err: converted.error, actorId: thiefId, itemInstanceId: item.instanceId },
      '훔친 물건 소유 문서 변환 실패',
    )
    return internalError(input)
  }
  const { doc } = converted

  // 상태 변경은 여기서부터 — 던지지 않는 세 단계를 한 동기 블록에서 한다.
  creature.inventory.splice(at, 1)
  const inserted = insertByInventoryOrder(thief.inventory, doc)
  deps.liveRegistry.register({ ...thief, inventory: inserted.inventory })
  deps.markObjectDirty(doc)

  return stolenResponse(input, 'creature', doc, inserted.index)
}

/**
 * 사람 소지품 성공(P) — owner를 행위자로 바꾼 교체 문서를 먼저 검증하고(실패 → `error{internal}`, 상태 그대로),
 * 대상 → 행위자 순으로 엔트리를 교체한 뒤 문서를 1회 마킹한다(줘 `commitGive` 선례). 대상에게는 소지품 델타
 * `inventory:removed`만 격리 송신한다 — 원본 성공은 대상에게 문구를 보내지 않는다.
 */
export function commitStealFromPlayer(
  deps: PeekStealHandlerDeps,
  input: StealCommitBase & { readonly victim: LiveCharacter; readonly object: ObjectInstance },
): HandlerResult {
  const { victim, object, thief, room } = input
  const thiefId = thief.character._id
  const victimId = victim.character._id
  const context = { actorId: thiefId, roomId: room.roomId }
  if (!victim.inventory.includes(object)) {
    safeLogError(deps.logger)({ ...context, victimId }, '훔칠 물건이 대상 소지품에 없음')
    return internalError(input)
  }
  const doc: ObjectInstance = { ...object, owner: { type: 'character', id: thiefId } }
  if (!isStorableObject(deps.logger, doc, context, '훔친 물건 문서 검증 실패')) {
    return internalError(input)
  }

  // 상태 변경은 여기서부터 — 한 동기 블록.
  const inserted = insertByInventoryOrder(thief.inventory, doc)
  deps.liveRegistry.register({ ...victim, inventory: withoutObject(victim.inventory, object) })
  deps.liveRegistry.register({ ...thief, inventory: inserted.inventory })
  deps.markObjectDirty(doc)

  isolateCall(
    safeLogError(deps.logger),
    { actorId: thiefId, victimId, step: 'stolenFrom' },
    '훔쳐 대상 소지품 델타 전송 실패 — 건너뛴다',
    () => deps.sendToCharacter(victimId, { type: 'inventory:removed', ids: [object._id] }),
  )
  return stolenResponse(input, 'player', doc, inserted.index)
}

/**
 * 실패(S18) — 몬스터면 적대 목록 끝에 행위자를 더한다(방이 RNOKIL이어도, PS11). 사람 대상에게
 * `world:stealNoticed`를 격리 송신하고, 행위자·대상을 뺀 방에 `world:stealObserved`를 보낸다(사람 대상은
 * `subjectIds`로 투명 필터). 라이브 엔트리·소지품·마킹은 바꾸지 않는다.
 */
export function commitStealFailure(
  deps: PeekStealHandlerDeps,
  input: StealCommitBase & { readonly victim: StealVictim; readonly itemName: string },
): HandlerResult {
  const { victim, itemName, thief, room } = input
  const thiefId = thief.character._id
  let subject: string[] = []
  let victimName: string
  if (victim.kind === 'creature') {
    registerEnemy(victim.creature, thiefId)
    victimName = victim.creature.name
  } else {
    const victimId = victim.live.character._id
    subject = [victimId]
    victimName = displayNameOf(deps, victim.live)
    const noticed: ServerEvent = {
      type: 'world:stealNoticed',
      actor: { characterId: thiefId, name: displayNameOf(deps, thief) },
      itemName,
    }
    isolateCall(
      safeLogError(deps.logger),
      { actorId: thiefId, victimId, step: 'stealNoticed' },
      '훔쳐 대상 통지 전송 실패 — 건너뛴다',
      () => deps.sendToCharacter(victimId, noticed),
    )
  }

  broadcastToObservers(deps, room, thiefId, {
    observed: (actorName) => ({
      type: 'world:stealObserved',
      actor: { characterId: thiefId, name: actorName },
      victimName,
      victimKind: victim.kind,
    }),
    killed: false,
    logFields: { actorId: thiefId, step: 'stealObserved' },
    alsoExclude: subject,
    subjectIds: subject,
  })
  return withLead(input.lead, [
    { type: 'world:stole', outcome: 'failed', victimKind: victim.kind, itemName },
  ])
}
