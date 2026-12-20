import type { ObjectInstance, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { floorInstanceIdOf, toFloorItem } from '../../items/toFloorItem.js'
import type { MarkObjectDeleted } from '../../save/markObjectDeleted.js'
import { insertFloorItem } from '../../world/nameOrder.js'
import {
  roomViewFor,
  sendItemObservers,
  sendObserverRoomView,
  type ItemObservedPayload,
  type ItemObserverDeps,
} from './itemObservers.js'

/**
 * 바닥 이동이 읽는 seam — 라이브 엔트리 교체·툼스톤 마킹·관찰자 전송. 아이템 명령 묶음(`ItemCommandDeps`)과 아이템
 * 사용 묶음(`ItemUseDeps`)이 모두 만족한다. 묶음 모듈을 import하지 않아 라우터를 거치는 순환을 만들지 않는다.
 */
export type CarriedToFloorDeps = ItemObserverDeps & {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'register'>
  readonly markObjectDeleted: MarkObjectDeleted
}

/** 소지품 제거 결과 — 본인 이벤트와 등록한 새 라이브 엔트리(호출처의 재조립 입력, 재조회 불필요). */
export interface CarriedRemoval<E> {
  readonly events: E
  readonly next: LiveCharacter
}

/**
 * 소각 — 소지품에서 `_id`로 빼 등록하고 툼스톤 마킹 → 본인 `inventory:removed`. 무장·쥐기 소각(`equipCommon.ts`)과
 * 아이템 사용 파괴(`itemUseCommon.ts`)가 쓴다. 전투상태를 다시 조립하지 않는다 — 착용품을 넘기는 호출처가 `next`로
 * 재조립을 직접 한다.
 */
export function burnCarried(
  deps: Pick<CarriedToFloorDeps, 'liveRegistry' | 'markObjectDeleted'>,
  current: LiveCharacter,
  object: ObjectInstance,
): CarriedRemoval<ServerEvent> {
  // 참조가 아니라 _id로 뺀다 — 마킹(_id)과 같은 기준이라 호출자가 다른 참조를 넘겨도 어긋나지 않는다.
  const next: LiveCharacter = {
    ...current,
    inventory: current.inventory.filter((doc) => doc._id !== object._id),
  }
  deps.liveRegistry.register(next)
  deps.markObjectDeleted(object._id)
  return { events: { type: 'inventory:removed', ids: [object._id] }, next }
}

/** `burnCarried`의 이벤트만 돌려주는 형태 — 무장·쥐기 소각 호출처용. */
export function burnObject(
  deps: Pick<CarriedToFloorDeps, 'liveRegistry' | 'markObjectDeleted'>,
  current: LiveCharacter,
  object: ObjectInstance,
): ServerEvent {
  return burnCarried(deps, current, object).events
}

/**
 * 소지품 하나를 방 바닥으로 옮기는 공용 원시 조각 — 버리기(`drop.ts`)와 무장·쥐기 튕김(`equipCommon.ts`), 아이템 사용
 * 성향 튕김(`itemUseCommon.ts`)이 쓴다.
 *
 * 순서(#224 버리기 선례): 바닥 아이템을 먼저 만든다(순수) → 소지품에서 `_id`로 빼고 `register` → `room.items` 이름
 * 순서 자리에 넣는다(`insertFloorItem`, 라이브 가변 carve-out) → `markObjectDeleted`(방 바닥은 비영속) → 관찰자 통지(방 뷰 포함) → 본인 이벤트
 * `[inventory:removed, result, world:room]`과 등록한 새 엔트리를 돌려준다. 전투상태를 다시 조립하지 않는다 — 착용품을
 * 넘기는 호출처는 돌려받은 `next`로 재조립을 직접 한다.
 *
 * `observed`는 관찰자에게 보낼 통지 내용, `result`는 본인에게 돌려줄 명령별 결과 이벤트다. `observed`가 없으면
 * (아이템 사용 성향 튕김 — 원본 방 문구 없음, magic1.c:618·422·726) 관찰자에게는 방 뷰만 보낸다.
 */
export function moveCarriedToFloor(
  deps: CarriedToFloorDeps,
  current: LiveCharacter,
  room: RoomNode,
  object: ObjectInstance,
  observed: ItemObservedPayload | undefined,
  result: ServerEvent,
): CarriedRemoval<ServerEvent[]> {
  const actorId = current.character._id
  const floor = toFloorItem(object, floorInstanceIdOf(object._id))

  // 상태 변경은 여기서부터다 — 아래 단계는 던지지 않는다.
  const next: LiveCharacter = {
    ...current,
    inventory: current.inventory.filter((doc) => doc._id !== object._id),
  }
  deps.liveRegistry.register(next)
  insertFloorItem(room.items, floor)
  deps.markObjectDeleted(object._id)

  if (observed === undefined) {
    sendObserverRoomView(deps, room, actorId, result.type)
  } else {
    sendItemObservers(deps, room, actorId, observed, { roomView: true })
  }
  const events: ServerEvent[] = [
    { type: 'inventory:removed', ids: [object._id] },
    result,
    roomViewFor(deps, room, actorId),
  ]
  return { events, next }
}
