import type { ObjectInstance, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { isSlotted } from '../../items/inventoryIntegrity.js'
import { composeCharacterFlags } from '../../character/flags.js'
import type { WearActor } from '../../items/wear.js'
import { toWearActor } from '../../items/wearActor.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { toInventoryItemView } from '../inventoryView.js'
import { makeErrorEvent } from '../serverEvent.js'
import { safeLogError } from '../isolate.js'
import { isStorableObject, type HandlerResult } from './itemHandlerCommon.js'
import { moveCarriedToFloor } from './carriedToFloor.js'
import type { RejectMessageContext } from './equipMessages.js'
import {
  sendItemObservers,
  type ItemObservedPayload,
  type ItemObserverOptions,
} from './itemObservers.js'

/**
 * 착용 계열 명령(입어·벗어·무장·쥐어와 `모두`) 공용 상태 변경 조각(스펙 §3.3, D12·D13).
 *
 * 모든 조각은 라이브 엔트리를 인자로 받고 그 엔트리에서 새 엔트리를 만든다. 핸들러는 은신 해제 헬퍼가 돌려준
 * 엔트리(`current`)를 넘긴다 — 이전 `live`로 등록하면 풀린 `hidden`이 되살아난다(`stealthRelease.ts`).
 */

/** 저장 전 검증 실패 문구 — 게임 규칙 거부가 아니라 내부 오류(`error{internal}`)다. */
export const EQUIP_STATE_INTERNAL_MESSAGE = '착용 상태를 저장할 수 없습니다'

/** 착용 상태 변경 결과 — 성공이면 본인 델타 `inventory:updated`, 실패면 그대로 돌려줄 `error{internal}`. */
export type EquipChangeResult =
  | { readonly ok: true; readonly updated: ServerEvent }
  | { readonly ok: false; readonly error: ServerEvent }

/** 관찰 통지 내용 — 착용 계열 action과 이름, `wearflag`(단일 착용만 값). */
export interface EquipObserved {
  readonly action: 'wear' | 'remove' | 'wield' | 'hold' | 'bounce'
  readonly itemNames: readonly string[]
  readonly wearflag: number | null
}

/**
 * 저장할 착용 상태가 유효한지 본다("유효 슬롯 범위"): 착용 문서는 `isSlotted`(`0 <= slot < MAXWEAR`), 탈착 문서는
 * `slot === null`. `objectSchema`는 slot 범위를 검사하지 않으므로 여기서 먼저 막는다.
 */
function hasValidEquipState(doc: ObjectInstance): boolean {
  return doc.equipped ? isSlotted(doc) : doc.slot === null
}

/** 바뀐 문서 하나가 저장 가능한지 — 실패면 로그를 남기고 false. 첫 실패에서 멈추므로 로그는 한 번이다. */
function isStorableChange(
  deps: Pick<ItemCommandDeps, 'logger'>,
  ownedIds: ReadonlySet<string>,
  context: { readonly actorId: string; readonly roomId: number },
  doc: ObjectInstance,
): boolean {
  if (!ownedIds.has(doc._id)) {
    safeLogError(deps.logger)({ ...context, objectId: doc._id }, '착용 상태 문서가 소지품에 없음')
    return false
  }
  if (!hasValidEquipState(doc)) {
    safeLogError(deps.logger)(
      { ...context, objectId: doc._id, equipped: doc.equipped, slot: doc.slot },
      '착용 상태 슬롯 범위 밖',
    )
    return false
  }
  return isStorableObject(deps.logger, doc, context, '착용 상태 문서 검증 실패')
}

/**
 * 바뀐 문서 목록 전체가 저장 가능한지. 호출부는 늘 바뀐 문서를 넘기므로 빈 목록은 저장 실패로 끊는다
 * (inventory:updated의 `items` min(1)을 어기지 않게).
 */
function isStorableChangeSet(
  deps: Pick<ItemCommandDeps, 'logger'>,
  ownedIds: ReadonlySet<string>,
  context: { readonly actorId: string; readonly roomId: number },
  changed: readonly ObjectInstance[],
): boolean {
  if (changed.length === 0) {
    safeLogError(deps.logger)(context, '바뀐 착용 상태 문서가 없음')
    return false
  }
  return changed.every((doc) => isStorableChange(deps, ownedIds, context, doc))
}

/**
 * 착용 상태 변경 — 바뀐 문서(`{...doc, equipped, slot}` 새 객체)들을 소지품의 같은 위치에 둔다.
 *
 * 순서: 문서마다 저장 전 검증(바뀐 문서 하나 이상·소지품에 있음·유효 slot·`objectSchema`) → 하나라도 실패면 로그 +
 * `error{internal}`(상관 키 반향, 상태 불변) → `liveRegistry.register({...current, inventory})` → 그 새 엔트리로
 * `refreshCombatState` 한 번 → 문서마다 `markObjectDirty`(입력 순서) → `inventory:updated`. 캐릭터 문서는 바뀌지
 * 않아 캐릭터 마킹은 없다(D13).
 */
export function applyEquipChange(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  changed: readonly ObjectInstance[],
  correlationId: string | undefined,
): EquipChangeResult {
  // 소지품 id·로그 문맥은 한 번만 만든다 — `모두` 처리에서 문서마다 소지품을 다시 훑지 않는다.
  const ownedIds = new Set(current.inventory.map((doc) => doc._id))
  const context = { actorId: current.character._id, roomId: room.roomId }
  if (!isStorableChangeSet(deps, ownedIds, context, changed)) {
    return {
      ok: false,
      error: makeErrorEvent('internal', EQUIP_STATE_INTERNAL_MESSAGE, correlationId),
    }
  }

  const byId = new Map(changed.map((doc) => [doc._id, doc]))
  const inventory = current.inventory.map((doc) => byId.get(doc._id) ?? doc)
  const next: LiveCharacter = { ...current, inventory }
  deps.liveRegistry.register(next)
  refreshCombatState(deps, next, deps.now())
  for (const doc of changed) deps.markObjectDirty(doc)

  return {
    ok: true,
    updated: { type: 'inventory:updated', items: changed.map(toInventoryItemView) },
  }
}

/**
 * 소각 — 소지품에서 빼고(새 배열 `register`) 툼스톤을 마킹한다. 미착용 아이템이 빠진 것이라 전투상태를 다시
 * 조립하지 않는다(D12). 본인 델타 `inventory:removed`를 돌려준다.
 */
export function burnObject(
  deps: Pick<ItemCommandDeps, 'liveRegistry' | 'markObjectDeleted'>,
  current: LiveCharacter,
  object: ObjectInstance,
): ServerEvent {
  // 참조가 아니라 _id로 뺀다 — 마킹(_id)과 같은 기준이라 호출자가 다른 참조를 넘겨도 어긋나지 않는다.
  const inventory = current.inventory.filter((doc) => doc._id !== object._id)
  deps.liveRegistry.register({ ...current, inventory })
  deps.markObjectDeleted(object._id)
  return { type: 'inventory:removed', ids: [object._id] }
}

/**
 * 튕김(무장·쥐기) — 성향으로 튕긴 물건을 방 바닥으로 옮긴다(오라클 `del_obj_crt` → `add_obj_rom`, command3.c:761·922,
 * 스펙 D6·D13). 착용 튕김은 상태 불변이라 이 조각을 쓰지 않는다.
 *
 * 바닥 이동·마킹·관찰 통지는 공용 원시 조각 `moveCarriedToFloor`가 한다(관찰자 `item:observed{bounce}` → `world:room`).
 * 본인 이벤트 `[inventory:removed, item:bounced{action}, world:room]`을 돌려준다.
 */
export function bounceToFloor(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  object: ObjectInstance,
  action: 'wield' | 'hold',
): ServerEvent[] {
  const observed: ItemObservedPayload = {
    action: 'bounce',
    itemNames: [object.name],
    containerName: null,
    amount: null,
    wearflag: null,
  }
  const result: ServerEvent = { type: 'item:bounced', action, itemName: object.name }
  return moveCarriedToFloor(deps, current, room, object, observed, result)
}

/** 본인 이벤트 `item:equipped`·`item:burned`가 허용하는 action(프로토콜이 단일 출처). */
type EquippedAction = Extract<ServerEvent, { type: 'item:equipped' }>['action']
type BurnedAction = Extract<ServerEvent, { type: 'item:burned' }>['action']

/** 소각 결과 — `[inventory:removed, item:burned{action}]`. 관찰자 통지는 없다(오라클 방 문구 없음). */
export function burnedEvents(
  deps: Pick<ItemCommandDeps, 'liveRegistry' | 'markObjectDeleted'>,
  current: LiveCharacter,
  object: ObjectInstance,
  action: BurnedAction,
): ServerEvent[] {
  const removed = burnObject(deps, current, object)
  return [removed, { type: 'item:burned', action, itemName: object.name }]
}

/** 착용 판정 공통 입력 — 소지품·관찰자 flags(1회 합성)·착용 액터. 핸들러가 지목·명령별 필드를 덧붙인다. */
export function toEquipJudgeBase(
  current: LiveCharacter,
  now: number,
): {
  readonly inventory: readonly ObjectInstance[]
  readonly observerFlags: string
  readonly actor: WearActor
} {
  return {
    inventory: current.inventory,
    observerFlags: composeCharacterFlags(current.character, now),
    actor: toWearActor(current.character),
  }
}

/** 거부 문구 문맥 — 판정 결과의 대상·점유물 이름을 싣는다. `input`은 이름 지목 실패 문구(`%S`)만 쓴다. */
export function rejectContext(
  resolution: {
    readonly kind: 'rejected'
    readonly target?: { readonly name: string }
    readonly occupant?: { readonly name: string }
  },
  input?: string,
): RejectMessageContext {
  return {
    input,
    itemName: resolution.target?.name,
    occupantName: resolution.occupant?.name,
  }
}

/** 착용 계열 관찰 통지 옵션 — 착용·벗기·착용 튕김은 방 바닥이 바뀌지 않아 방 뷰를 보내지 않는다(§3.2). */
export const OBSERVED_ONLY = { roomView: false } as const

/**
 * 착용 상태 변경을 반영하고 관찰 통지를 한 번 보낸다 — `applyEquipChange` 성공 뒤에만 `observed`를 보낸다.
 * 실패면 상태·통지 없이 `error{internal}`을 돌려준다. 핸들러는 성공이면 `[updated, 본인 결과 이벤트]`를 반환한다.
 */
export function commitEquipChange(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  changed: readonly ObjectInstance[],
  observed: EquipObserved,
  correlationId: string | undefined,
): EquipChangeResult {
  const change = applyEquipChange(deps, current, room, changed, correlationId)
  if (change.ok) sendEquipObserved(deps, room, current.character._id, observed, OBSERVED_ONLY)
  return change
}

/**
 * 착용 성공 분기 공통 — `commitEquipChange` 뒤 실패면 `error{internal}`, 성공이면 본인
 * `[inventory:updated, item:equipped{action, items:[바뀐 문서 이름], wearflag}]`. 관찰 payload와 본인 이벤트가 같은
 * 이름·wearflag를 쓰므로 한 번만 조립한다(`모두`는 wearflag null).
 */
export function commitEquipped(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  changed: readonly ObjectInstance[],
  head: { readonly action: EquippedAction; readonly wearflag: number | null },
  correlationId: string | undefined,
): HandlerResult {
  const items = changed.map((doc) => doc.name)
  const observed: EquipObserved = { ...head, itemNames: items }
  const change = commitEquipChange(deps, current, room, changed, observed, correlationId)
  if (!change.ok) return change.error
  return [change.updated, { type: 'item:equipped', ...head, items }]
}

/** 착용 계열 관찰 통지 — 컨테이너·금액이 없는 `item:observed`(투명 행위자 필터는 `sendItemObservers`가 한다). */
export function sendEquipObserved(
  deps: ItemCommandDeps,
  room: RoomNode,
  actorId: string,
  observed: EquipObserved,
  options: ItemObserverOptions,
): void {
  sendItemObservers(
    deps,
    room,
    actorId,
    {
      action: observed.action,
      itemNames: [...observed.itemNames],
      containerName: null,
      amount: null,
      wearflag: observed.wearflag,
    },
    options,
  )
}
