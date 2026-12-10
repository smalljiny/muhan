import type { Character, ClientCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { planDropAll, type DropAllOutcome } from '../../items/all.js'
import { addCapped } from '../../items/drop.js'
import { floorInstanceIdOf, toFloorItem } from '../../items/toFloorItem.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { makeErrorEvent } from '../serverEvent.js'
import { roomViewFor, sendItemObservers, type ItemObservedPayload } from './itemObservers.js'

/**
 * `모두` 버리기 — `item:drop{all:true, target?}`(오라클 `drop_all_rom`, command2.c:1492-1574, 스펙 §3.1·§3.2·§3.3,
 * D8·D9·D12).
 *
 * `drop.ts`가 은신 해제(1278 — `모두` 분기보다 앞이라 거부돼도 풀린다)·flags 합성까지 끝낸 뒤 여기로 넘긴다.
 * 판정은 순수 함수 `planDropAll`(`items/all.ts`)이 하고, 여기서는 상태 변경·마킹·통지만 한다.
 *
 * ## 처리
 * - 거부(`event-locked`·`empty`) → `error{rule_rejected, 오라클 문구}` 하나. 상태·마킹·관찰 전송 없음.
 * - 일반 방(`dropAllToFloor`): 바닥 아이템을 먼저 모두 만든 뒤(순수) 소지품에서 빼고(새 배열 `register`)
 *   `room.items` 끝에 소지품 순서대로 `drop:<_id>`를 붙인다(라이브 가변 carve-out, 단일 버리기 선례). 마킹은
 *   `markObjectDeleted`를 소지품 순서대로 각 1회(바닥은 비영속이라 더하는 마킹이 없다). 본인
 *   `[inventory:removed{ids}, item:dropped, world:room]`, 관찰자 `item:observed{drop, itemNames}` → `world:room`.
 * - 제물 방(`sacrificeAll`, RDUMPR): 물건을 모두 없애고 금화를 물건마다 10 더한다(1550, 경험치 없음). 마킹은
 *   `markCharacterDirty` → `markObjectDeleted`×N(더하는 쪽 먼저, D8). 본인 `[inventory:removed, item:dropped
 *   {sacrificed}, character:stats]`, 관찰자 `item:observed{drop}`만(바닥이 바뀌지 않아 `world:room` 없음, D9).
 *
 * 제거 델타·결과 이벤트·관찰 통지는 물건 수와 무관하게 각 1회이고, 이름·id는 소지품 순서다. 투명 행위자의
 * 관찰 생략은 공용 헬퍼(`sendItemObservers`)가 한다.
 */

type HandlerResult = ServerEvent | readonly ServerEvent[]
type DropCommand = Extract<ClientCommand, { type: 'item:drop' }>
type DropAllSuccess = Extract<DropAllOutcome, { kind: 'drop' }>
type DropAllRejectKind = Exclude<DropAllOutcome['kind'], DropAllSuccess['kind']>

/** 거부 문구 — 오라클 원문(command2.c). */
const REJECT_MESSAGES: Record<DropAllRejectKind, string> = {
  // command2.c:1511 (원문 끝 개행은 뺀다)
  'event-locked': '임무 아이템이 있어 모두 버릴 수 없습니다.',
  // command2.c:1561
  empty: '당신은 아무것도 가지고 있지 않습니다.',
}

/** 소지품에서 버린 참조들을 뺀 새 배열. */
function withoutObjects(
  inventory: readonly ObjectInstance[],
  objects: readonly ObjectInstance[],
): ObjectInstance[] {
  const dropped = new Set(objects)
  return inventory.filter((instance) => !dropped.has(instance))
}

/** 본인 반환 앞 두 이벤트 — 제거 델타와 결과. */
function removedAndDropped(
  objects: readonly ObjectInstance[],
  sacrificed: boolean,
): readonly ServerEvent[] {
  return [
    { type: 'inventory:removed', ids: objects.map((object) => object._id) },
    { type: 'item:dropped', items: objects.map((object) => object.name), sacrificed, all: true },
  ]
}

/** 버린 물건들의 관찰 통지 내용. */
function droppedObserved(objects: readonly ObjectInstance[]): ItemObservedPayload {
  return {
    action: 'drop',
    itemNames: objects.map((object) => object.name),
    containerName: null,
    amount: null,
  }
}

/** 일반 방 — 바닥 아이템을 먼저 만든 뒤(순수) 상태를 바꾼다. */
function dropAllToFloor(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  objects: readonly ObjectInstance[],
): HandlerResult {
  const characterId = live.character._id
  const floors = objects.map((object) => toFloorItem(object, floorInstanceIdOf(object._id)))

  // 상태 변경은 여기서부터다 — 아래 단계는 던지지 않는다.
  deps.liveRegistry.register({ ...live, inventory: withoutObjects(live.inventory, objects) })
  room.items.push(...floors)
  for (const object of objects) deps.markObjectDeleted(object._id)

  sendItemObservers(deps, room, characterId, droppedObserved(objects), { roomView: true })
  return [...removedAndDropped(objects, false), roomViewFor(deps, room, characterId)]
}

/** 제물 방(RDUMPR) — 물건을 모두 없애고 금화를 더한다. 바닥은 바뀌지 않는다. */
function sacrificeAll(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  outcome: DropAllSuccess,
  now: number,
): HandlerResult {
  const { objects } = outcome
  const character: Character = {
    ...live.character,
    gold: addCapped(live.character.gold, outcome.sacrificeGold),
  }
  // 상태를 바꾸기 전에 응답 스탯을 만든다 — 파생이 던져도 레지스트리가 바뀌지 않게 한다.
  const statsEvent = characterStatsEvent(character, now)

  deps.liveRegistry.register({
    ...live,
    character,
    inventory: withoutObjects(live.inventory, objects),
  })
  // 더하는 쪽(캐릭터 보상) 먼저, 지우는 쪽(툼스톤) 나중(D8).
  deps.markCharacterDirty(character._id, character)
  for (const object of objects) deps.markObjectDeleted(object._id)

  sendItemObservers(deps, room, character._id, droppedObserved(objects), { roomView: false })
  return [...removedAndDropped(objects, true), statsEvent]
}

/**
 * `모두` 버리기 처리. `live`는 은신 해제가 끝난 엔트리, `flags`는 그 엔트리로 1회 합성한 관찰자 flags다.
 */
export function handleDropAll(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  command: DropCommand,
  flags: string,
  now: number,
): HandlerResult {
  const outcome = planDropAll({
    inventory: live.inventory,
    observerFlags: flags,
    observerClass: live.character.class,
    roomFlags: room.flags,
    filter: command.target,
  })
  if (outcome.kind !== 'drop') {
    return makeErrorEvent('rule_rejected', REJECT_MESSAGES[outcome.kind], command.id)
  }
  return outcome.sacrifice
    ? sacrificeAll(deps, live, room, outcome, now)
    : dropAllToFloor(deps, live, room, outcome.objects)
}
