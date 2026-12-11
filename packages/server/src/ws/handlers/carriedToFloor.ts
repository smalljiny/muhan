import type { ObjectInstance, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { floorInstanceIdOf, toFloorItem } from '../../items/toFloorItem.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { roomViewFor, sendItemObservers, type ItemObservedPayload } from './itemObservers.js'

/**
 * 소지품 하나를 방 바닥으로 옮기는 공용 원시 조각 — 버리기(`drop.ts`)와 무장·쥐기 튕김(`equipCommon.ts`)이 쓴다.
 *
 * 순서(#224 버리기 선례): 바닥 아이템을 먼저 만든다(순수) → 소지품에서 `_id`로 빼고 `register` → `room.items` 끝에
 * 붙인다(라이브 가변 carve-out) → `markObjectDeleted`(방 바닥은 비영속) → 관찰자 통지(방 뷰 포함) → 본인 이벤트
 * `[inventory:removed, result, world:room]`을 돌려준다. 미착용 물건이 빠진 것이라 전투상태를 다시 조립하지 않는다.
 *
 * `observed`는 관찰자에게 보낼 통지 내용, `result`는 본인에게 돌려줄 명령별 결과 이벤트다.
 */
export function moveCarriedToFloor(
  deps: ItemCommandDeps,
  current: LiveCharacter,
  room: RoomNode,
  object: ObjectInstance,
  observed: ItemObservedPayload,
  result: ServerEvent,
): ServerEvent[] {
  const actorId = current.character._id
  const floor = toFloorItem(object, floorInstanceIdOf(object._id))

  // 상태 변경은 여기서부터다 — 아래 단계는 던지지 않는다.
  const inventory = current.inventory.filter((doc) => doc._id !== object._id)
  deps.liveRegistry.register({ ...current, inventory })
  room.items.push(floor)
  deps.markObjectDeleted(object._id)

  sendItemObservers(deps, room, actorId, observed, { roomView: true })
  return [
    { type: 'inventory:removed', ids: [object._id] },
    result,
    roomViewFor(deps, room, actorId),
  ]
}
