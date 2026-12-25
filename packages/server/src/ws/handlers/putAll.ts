import type {
  ClientCommand,
  ContainedObject,
  ItemInstance,
  ObjectInstance,
  RoomNode,
  ServerEvent,
} from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { planPutAll, type PutAllOutcome } from '../../items/allContainer.js'
import type { ContainerSelector } from '../../items/containerTarget.js'
import { toContainedObject } from '../../items/containedConversion.js'
import { replaceById } from '../../items/containerContents.js'
import { floorInstanceIdOf, toFloorItem } from '../../items/toFloorItem.js'
import { insertFloorItem, withContained } from '../../world/nameOrder.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import { sendItemObservers } from './itemObservers.js'
import { isStorableObject, withoutObjects, type HandlerResult } from './itemHandlerCommon.js'
import { PUT_CONTAINER_REJECT_MESSAGES, PUT_STORE_FAILED_MESSAGE } from './itemRejectMessages.js'

/**
 * `모두` 넣기 — `item:put{all:true, target?, 컨테이너}`(오라클 `drop_all_obj`, command2.c:1584-1683, 스펙 §3.1·
 * §3.2·§3.3, D8·D10).
 *
 * `put.ts`가 컨테이너 지목 접기·은신 해제(1278 — `drop` 함수 첫머리라 `모두` 분기보다 앞이고 거부돼도 풀린다)·
 * flags 합성까지 끝낸 뒤 여기로 넘긴다. 판정은 순수 함수 `planPutAll`(`items/allContainer.ts`)이 하고, 여기서는
 * 상태 변경·마킹·통지만 한다.
 *
 * ## 처리
 * - 거부(`container-not-found`·`not-container`·`empty`·`all-failed`) → `error{rule_rejected, 오라클 문구}` 하나.
 *   상태·마킹·관찰 전송 없음.
 * - 소지·착용 컨테이너(`putAllIntoOwned`): 넣은 물건을 모두 `toContainedObject`로 붙이고 `shotscur`를 그만큼 늘린 새
 *   컨테이너 문서를 먼저 만들어 저장 스키마로 검증한다(실패면 로그 후 `error{internal}`, 상태 불변). 그다음 그 문서로
 *   교체하고, 넣거나 없앤 물건을 소지품에서 뺀다(새 배열 `register`). 마킹은
 *   `markObjectDirty(컨테이너)` 1회 → `markObjectDeleted`×(넣음+소멸)(더하는 쪽 먼저, D8). 들어간 것이 없으면
 *   (OCNDES 전부 소멸) 컨테이너가 그대로라 `markObjectDirty`를 하지 않는다.
 * - 바닥 컨테이너(`putAllIntoFloor`): 소지품에서 빼고, `room.items`의 그 컨테이너 객체에 `drop:<_id>` 바닥 아이템을
 *   소지품 순서대로 하나씩 이름 순서 자리에 넣고 `shotscur`를 늘린다(아래 carve-out). 바닥은 비영속이라 `markObjectDeleted`×N뿐이다.
 * - OCNDES 컨테이너는 `planPutAll`이 들어갈 물건을 모두 `destroyed`로 돌려 컨테이너가 바뀌지 않는다(D10).
 *
 * 본인 반환은 `[inventory:removed{ids: 넣음+소멸}, item:put{items, containerName, destroyed}]`이고, OCONTN·용량 실패가
 * 있으면 끝에 `error{rule_rejected, "%I안에 더이상 물건을 넣을 수 없습니다."}`를 덧붙인다. 관찰자는 컨테이너에 실제로
 * 들어간 이름이 있을 때만 `item:observed{action:'put'}`을 1회 받는다(오라클 방 문구에 소멸분이 없다, D10). 방 바닥
 * 목록 자체는 바뀌지 않아 `world:room`은 보내지 않는다. 투명 행위자의 관찰 생략은 공용 헬퍼가 한다.
 *
 * ## 바닥 컨테이너 내용물 — 라이브 가변 carve-out
 * 단일 넣기(`put.ts` 헤더)와 같다 — `planPutAll`이 돌려준 **같은 참조**의 `contains`·`shotscur`를 제자리에서 바꾼다.
 * `contains` 배열은 바닥 아이템 인스턴스마다 따로 있어야 한다(#225 템플릿 공유 주의 — 공유하면 다른 컨테이너까지
 * 바뀐다). 캐릭터 문서·소지품 배열·소유 컨테이너 문서는 불변 갱신으로 새로 만든다.
 */

type PutCommand = Extract<ClientCommand, { type: 'item:put' }>
type PutAllSuccess = Extract<PutAllOutcome, { kind: 'put' }>
type PutAllRejectKind = Exclude<PutAllOutcome['kind'], PutAllSuccess['kind'] | 'all-failed'>

/** 거부 문구 — 오라클 원문(command2.c). `all-failed`는 컨테이너 이름을 치환한다(`fullMessage`). */
const REJECT_MESSAGES: Record<PutAllRejectKind, string> = {
  ...PUT_CONTAINER_REJECT_MESSAGES,
  // command2.c:1660
  empty: '당신은 그것 안에 넣을 물건을 아무것도 갖고 있지 않습니다.',
}

/** command2.c:1665 `"%I안에 더이상 물건을 넣을 수 없습니다."`. */
function fullMessage(containerName: string): string {
  return `${containerName}안에 더이상 물건을 넣을 수 없습니다.`
}

/** 넣은 물건을 넣은 순서대로 하나씩 이름 순서 자리에 넣고 `shotscur`를 그만큼 늘린 새 컨테이너 문서(순수). */
function withPutContents(
  container: ObjectInstance,
  put: readonly ObjectInstance[],
): ObjectInstance {
  const contains = put.reduce<ContainedObject[]>(
    (acc, object) => withContained(acc, toContainedObject(object)).contains,
    container.contains,
  )
  return {
    ...container,
    contains,
    shotscur: container.shotscur + put.length,
  }
}

/**
 * 소지·착용 컨테이너 — 새 컨테이너 문서를 먼저 만들어 저장 스키마로 검증한 뒤(상태 변경 전) 상태를 바꾼다.
 * 검증에 실패하면 로그를 남기고 false — 상태·마킹 없음. 들어간 것이 없으면(OCNDES 전부 소멸) 컨테이너를 마킹하지
 * 않으므로 검증하지 않는다.
 */
function putAllIntoOwned(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  container: ObjectInstance,
  outcome: PutAllSuccess,
): boolean {
  const removed = [...outcome.put, ...outcome.destroyed]
  const changed = outcome.put.length > 0
  const nextContainer = withPutContents(container, outcome.put)
  const context = { actorId: live.character._id, roomId: room.roomId }
  if (changed && !isStorableObject(deps.logger, nextContainer, context)) return false

  const remaining = withoutObjects(live.inventory, removed)
  const inventory = changed ? replaceById(remaining, nextContainer) : remaining
  deps.liveRegistry.register({ ...live, inventory })
  // 더하는 쪽(컨테이너 갱신) 먼저, 지우는 쪽(툼스톤) 나중(D8).
  if (changed) deps.markObjectDirty(nextContainer)
  for (const object of removed) deps.markObjectDeleted(object._id)
  return true
}

/** 바닥 컨테이너 — 바닥 아이템을 먼저 모두 만든 뒤(순수) 소지품 교체·제자리 변경을 한다. */
function putAllIntoFloor(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  container: ItemInstance,
  outcome: PutAllSuccess,
): void {
  const removed = [...outcome.put, ...outcome.destroyed]
  // 넣기 전 `_id`로 instanceId를 만든다(D6) — 내용물은 `drop:<_id>:<경로>`.
  const floors = outcome.put.map((object) => toFloorItem(object, floorInstanceIdOf(object._id)))

  deps.liveRegistry.register({ ...live, inventory: withoutObjects(live.inventory, removed) })
  // 라이브 가변 carve-out — 헤더 참조.
  for (const floor of floors) insertFloorItem(container.contains, floor)
  container.shotscur += floors.length
  for (const object of removed) deps.markObjectDeleted(object._id)
}

/** 본인 반환 — 제거 델타 → 결과 → (실패가 있으면) 안내. */
function putAllEvents(outcome: PutAllSuccess, correlationId: string | undefined): ServerEvent[] {
  const containerName = outcome.target.container.name
  const events: ServerEvent[] = [
    {
      type: 'inventory:removed',
      ids: [...outcome.put, ...outcome.destroyed].map((object) => object._id),
    },
    {
      type: 'item:put',
      items: outcome.put.map((object) => object.name),
      containerName,
      destroyed: outcome.destroyed.map((object) => object.name),
    },
  ]
  return outcome.failed.length > 0
    ? [...events, makeErrorEvent('rule_rejected', fullMessage(containerName), correlationId)]
    : events
}

/**
 * `모두` 넣기 처리. `live`는 은신 해제가 끝난 엔트리, `flags`는 그 엔트리로 1회 합성한 관찰자 flags다.
 */
export function handlePutAll(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  command: PutCommand,
  container: ContainerSelector,
  flags: string,
): HandlerResult {
  const outcome = planPutAll({
    inventory: live.inventory,
    room,
    container,
    observerFlags: flags,
    observerClass: live.character.class,
    filter: command.target,
  })
  if (outcome.kind === 'all-failed') {
    return makeErrorEvent('rule_rejected', fullMessage(outcome.containerName), command.id)
  }
  if (outcome.kind !== 'put') {
    return makeErrorEvent('rule_rejected', REJECT_MESSAGES[outcome.kind], command.id)
  }

  const { target } = outcome
  if (target.location === 'floor') putAllIntoFloor(deps, live, target.container, outcome)
  else if (!putAllIntoOwned(deps, live, room, target.container, outcome)) {
    return makeErrorEvent('internal', PUT_STORE_FAILED_MESSAGE, command.id)
  }

  if (outcome.put.length > 0) {
    sendItemObservers(
      deps,
      room,
      live.character._id,
      {
        action: 'put',
        itemNames: outcome.put.map((object) => object.name),
        containerName: target.container.name,
        amount: null,
        wearflag: null,
      },
      { roomView: false },
    )
  }
  return putAllEvents(outcome, command.id)
}
