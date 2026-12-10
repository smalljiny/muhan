import type {
  Character,
  ClientCommand,
  ContainedObject,
  ItemInstance,
  ObjectInstance,
  OwnedObject,
  RoomNode,
  ServerEvent,
} from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { pickupMoney } from '../../economy/moneyService.js'
import { planTakeAll, type TakeAllOutcome, type TakeAllSource } from '../../items/allContainer.js'
import { carryState } from '../../items/carryState.js'
import { insertAllById } from '../../items/inventoryOrder.js'
import type { ContainerSelector } from '../../items/containerTarget.js'
import { toOwnedFromContained } from '../../items/containedConversion.js'
import { replaceById } from '../../items/containerContents.js'
import { takeAllTransition } from '../../items/flagTransitions.js'
import { MONEY } from '../../items/taxonomy.js'
import { toOwnedObject, type ToOwnedObjectResult } from '../../items/toOwnedObject.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { makeErrorEvent } from '../serverEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { safeLogError } from '../isolate.js'
import { sendItemObservers } from './itemObservers.js'

/**
 * `모두` 꺼내기 — `item:take{all:true, target?, 컨테이너}`(오라클 `get_all_obj`, command2.c:1040-1144, 스펙 §3.1·
 * §3.2·§3.3, D7·D8).
 *
 * `take.ts`가 컨테이너 지목 접기·은신 해제(712 — `get` 첫머리라 `모두` 분기보다 앞이고 거부돼도 풀린다)·flags
 * 합성까지 끝낸 뒤 여기로 넘긴다. 판정은 순수 함수 `planTakeAll`(`items/allContainer.ts`)이 하고, 여기서는 상태
 * 변경·마킹·통지만 한다.
 *
 * ## 처리 순서 — 실패할 수 있는 준비를 끝낸 뒤에만 상태를 바꾼다
 * 1. `planTakeAll` — 거부(`container-not-found`·`not-container`·`empty`·`all-failed`)면 `error{rule_rejected, 오라클
 *    문구}` 하나. 상태·마킹·관찰 전송 없음.
 * 2. 준비 — 일반 물건마다 새 `_id`로 소유 문서를 만든다(바닥 컨테이너 내용물은 `toOwnedObject`, 소지·착용 컨테이너
 *    내용물은 `toOwnedFromContained`, 둘 다 `모두` 꺼내기 전이 `takeAllTransition` — OTEMPP면 OPERM2·OTEMPP 해제 뒤
 *    OPERMT→OPERM2, D7). 변환 실패 항목은 로그를 남기고 건너뛰어 컨테이너에 남긴다(`모두` 줍기 선례). 남는 성공이
 *    없으면 `error{internal}` — 상태 불변. 금화 합산 결과·응답 스탯도 여기서 만든다.
 * 3. 상태 변경 — 컨테이너에서 꺼낸 내용물을 빼고 `shotscur`를 그 수만큼 줄인다(소유 컨테이너는 새 문서로 교체,
 *    바닥 컨테이너는 아래 carve-out). 소지품은 `_id` 정렬 삽입을 차례로 접어 새 배열로 등록한다(불변). 마킹은 새
 *    문서마다 `markObjectDirty`(삽입 순서) → (금화) `markCharacterDirty` → (소유 컨테이너) `markObjectDirty(컨테이너)`
 *    1회(더하는 쪽 먼저, D8).
 * 4. 통지 — 꺼낸 일반 물건 이름이 있을 때만 관찰자 `item:observed{action:'take', itemNames}` 1회. 오라클은 금화 분기
 *    (1105-1108)에서 방 문구 `str`에 금화를 넣지 않고 `str`이 비면 방송하지 않는다(1133). 방 바닥 목록 자체는
 *    바뀌지 않아 `world:room`은 보내지 않는다(§3.3). 투명 행위자의 관찰 생략은 공용 헬퍼가 한다(#259).
 *
 * 본인 반환: `item:taken{items(금화 제외, 컨테이너 순서), containerName, gold(새 소지금|null)}` → `inventory:added`×N
 * (삽입 순서, 그 시점 `index`) → (금화) `character:stats` → (무게·개수 실패가 있었으면) `error{rule_rejected,
 * "가지고 있는 물건이 너무 무거워 들 수가 없습니다."}`.
 *
 * ## 바닥 컨테이너 내용물 — 라이브 가변 carve-out
 * 단일 꺼내기(`take.ts` 헤더)와 같다 — `planTakeAll`이 돌려준 **같은 참조**의 `contains` 배열을 제자리에서 바꾸고
 * `shotscur`를 줄인다. `contains` 배열은 바닥 아이템 인스턴스마다 따로 있어야 한다(#225 템플릿 공유 주의 — 공유하면
 * 다른 컨테이너까지 바뀐다). 캐릭터 문서·소지품 배열·소유 컨테이너 문서는 불변 갱신으로 새로 만든다.
 *
 * 오라클과 다른 점은 판정 쪽(`items/allContainer.ts` 헤더 `모두` 꺼내기)에 적었다. 핸들러 쪽 차이: OPERMT
 * 컨테이너의 방 저장·`savegame_nomsg`(1138-1142)는 없다 — 소유 문서는 저장 라우트가 영속한다.
 */

type HandlerResult = ServerEvent | readonly ServerEvent[]
type TakeCommand = Extract<ClientCommand, { type: 'item:take' }>
type TakenOutcome = Extract<TakeAllOutcome, { kind: 'taken' }>
type TakeAllRejectKind = Exclude<TakeAllOutcome['kind'], TakenOutcome['kind']>

/** 거부 문구 — 오라클 원문(command2.c). */
const REJECT_MESSAGES: Record<TakeAllRejectKind, string> = {
  // command2.c:841
  'container-not-found': '그런것은 보이지 않습니다.',
  // command2.c:846
  'not-container': '그것은 담는 종류가 아닙니다.',
  // command2.c:1124
  empty: '그 안에는 아무것도 없습니다.',
  // command2.c:1129
  'all-failed': '가지고 있는 물건이 너무 무거워 들 수가 없습니다.',
}

/** 꺼내기로 확정된 내용물 — 금화는 문서가 없다. */
interface Picked {
  readonly content: ItemInstance | ContainedObject
  readonly doc?: OwnedObject
}

/** 내용물 → 새 소유 문서 변환기(`모두` 꺼내기 전이). */
type Convert<T> = (content: T, id: string) => ToOwnedObjectResult

/** 일반 물건을 소유 문서로 바꾼다. 실패 항목은 로그 후 뺀다. 상태를 바꾸지 않는다. */
function pickContents<T extends ItemInstance | ContainedObject>(
  deps: ItemCommandDeps,
  room: RoomNode,
  characterId: string,
  contents: readonly T[],
  convert: Convert<T>,
): readonly Picked[] {
  return contents.flatMap((content): Picked[] => {
    if (content.type === MONEY) return [{ content }]
    const converted = convert(content, deps.newObjectId())
    if (converted.ok) return [{ content, doc: converted.doc }]
    safeLogError(deps.logger)(
      { err: converted.error, actorId: characterId, roomId: room.roomId, itemName: content.name },
      '모두 꺼내기 소유 문서 변환 실패',
    )
    return []
  })
}

/** 준비 — 바닥·소유 컨테이너가 변환 함수만 다르다. */
function preparePicked(
  deps: ItemCommandDeps,
  characterId: string,
  room: RoomNode,
  source: TakeAllSource,
): readonly Picked[] {
  if (source.location === 'floor') {
    return pickContents(deps, room, characterId, source.contents, (content, id) =>
      toOwnedObject(content, characterId, id, takeAllTransition),
    )
  }
  return pickContents(deps, room, characterId, source.contents, (content, id) =>
    toOwnedFromContained(content, characterId, id, takeAllTransition),
  )
}

/**
 * 컨테이너에서 꺼낸 내용물을 뺀다. 소유 컨테이너는 새 문서로 교체한 새 소지품과 그 문서를, 바닥 컨테이너는
 * 제자리에서 바꾸고(헤더 carve-out) 소지품을 그대로 돌려준다. 준비가 끝난 뒤에만 부른다.
 */
function detachContents(
  inventory: readonly ObjectInstance[],
  source: TakeAllSource,
  picked: readonly Picked[],
): { readonly inventory: readonly ObjectInstance[]; readonly container?: ObjectInstance } {
  const removed = new Set<ItemInstance | ContainedObject>(picked.map((entry) => entry.content))
  const shotscur = Math.max(source.container.shotscur - picked.length, 0)
  if (source.location === 'floor') {
    const { container } = source
    const remaining = container.contains.filter((content) => !removed.has(content))
    // 라이브 가변 carve-out — 헤더 참조.
    container.contains.splice(0, container.contains.length, ...remaining)
    container.shotscur = shotscur
    return { inventory }
  }
  const container: ObjectInstance = {
    ...source.container,
    contains: source.container.contains.filter((content) => !removed.has(content)),
    shotscur,
  }
  return { inventory: replaceById(inventory, container), container }
}

/** 상태 변경·마킹·통지 — 준비가 끝난 `picked`(1개 이상)로만 부른다. */
function commitTakeAll(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  picked: readonly Picked[],
  outcome: TakenOutcome,
  now: number,
): readonly ServerEvent[] {
  const { source } = outcome
  const docs = picked.flatMap((entry) => (entry.doc === undefined ? [] : [entry.doc]))
  const hasMoney = picked.some((entry) => entry.doc === undefined)
  const gold = hasMoney
    ? pickupMoney(live.character.gold, { objnum: 0, type: MONEY, value: outcome.gold }).goldAfter
    : live.character.gold
  const character: Character = { ...live.character, gold }
  // 상태를 바꾸기 전에 응답 스탯을 만든다 — 파생이 던져도 컨테이너·레지스트리가 바뀌지 않게 한다.
  const stats = hasMoney ? [characterStatsEvent(character, now)] : []

  // 상태 변경은 여기서부터다.
  const detached = detachContents(live.inventory, source, picked)
  const { inventory, inserted } = insertAllById<ObjectInstance>(detached.inventory, docs)
  const added = inserted.map(({ doc, index }): ServerEvent => ({
    type: 'inventory:added',
    item: toInventoryItemView(doc),
    index,
  }))
  deps.liveRegistry.register({ ...live, character, inventory })
  // 더하는 쪽(새 문서) 먼저, 컨테이너 갱신 나중(D8).
  for (const doc of docs) deps.markObjectDirty(doc)
  if (hasMoney) deps.markCharacterDirty(character._id, character)
  if (detached.container !== undefined) deps.markObjectDirty(detached.container)

  const itemNames = docs.map((doc) => doc.name)
  const containerName = source.container.name
  if (itemNames.length > 0) {
    sendItemObservers(
      deps,
      room,
      character._id,
      { action: 'take', itemNames, containerName, amount: null },
      { roomView: false },
    )
  }
  return [
    { type: 'item:taken', items: itemNames, containerName, gold: hasMoney ? gold : null },
    ...added,
    ...stats,
  ]
}

/**
 * `모두` 꺼내기 처리. `live`는 은신 해제가 끝난 엔트리, `flags`는 그 엔트리로 1회 합성한 관찰자 flags다.
 */
export function handleTakeAll(
  deps: ItemCommandDeps,
  live: LiveCharacter,
  room: RoomNode,
  command: TakeCommand,
  container: ContainerSelector,
  flags: string,
  now: number,
): HandlerResult {
  const outcome = planTakeAll({
    inventory: live.inventory,
    room,
    container,
    observerFlags: flags,
    gold: live.character.gold,
    carrier: carryState(live, flags),
    filter: command.target,
  })
  if (outcome.kind !== 'taken') {
    return makeErrorEvent('rule_rejected', REJECT_MESSAGES[outcome.kind], command.id)
  }

  const picked = preparePicked(deps, live.character._id, room, outcome.source)
  if (picked.length === 0) {
    return makeErrorEvent('internal', '꺼낸 아이템을 소지품으로 옮길 수 없습니다', command.id)
  }

  const events = commitTakeAll(deps, live, room, picked, outcome, now)
  if (!outcome.tooHeavy) return events
  return [...events, makeErrorEvent('rule_rejected', REJECT_MESSAGES['all-failed'], command.id)]
}
