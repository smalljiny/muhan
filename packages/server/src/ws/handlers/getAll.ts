import type {
  Character,
  ClientCommand,
  ItemInstance,
  OwnedObject,
  RoomNode,
  ServerEvent,
} from 'shared'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { MarkObjectDirty } from '../../save/markObjectDirty.js'
import { planGetAll, type GetAllOutcome } from '../../items/all.js'
import { carryState } from '../../items/carryState.js'
import { MONEY } from '../../items/taxonomy.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import { isQuestCompleted } from '../../quest/quests.js'
import type { RefreshCombatStateDeps } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import { safeLogError } from '../isolate.js'
import { getRejectMessage } from './getMessages.js'
import { roomViewFor, sendItemObservers, type ItemObserverDeps } from './itemObservers.js'
import {
  insertAllWithEvents,
  retainInPlace,
  settleAllGold,
  type HandlerResult,
} from './itemHandlerCommon.js'
import {
  commitQuestCompletion,
  prepareQuestCompletion,
  questCompletedEvents,
  type PreparedQuestCompletion,
} from './questCommit.js'

/**
 * `모두` 줍기 — `item:get{all:true, target?}`(오라클 `get_all_rom`, command2.c:909-1030, 스펙 §3.2·§3.3 `모두`).
 *
 * `get.ts`가 은신 해제(712)·flags 합성까지 공유한 뒤 여기로 넘긴다 — 그래서 사전 게이트 거부·전부 실패여도 은신은
 * 이미 풀려 있다. 판정은 순수 함수 `planGetAll`(`items/all.ts`)이 하고, 여기서는 상태 변경·마킹·통지만 한다.
 *
 * ## 처리 순서 — 실패할 수 있는 준비를 끝낸 뒤에만 상태를 바꾼다
 * 1. `planGetAll` — 거부(사전 게이트·`empty`·`all-failed`)면 `error{rule_rejected}` 하나, 상태 불변.
 * 2. 준비 — 일반 물건마다 새 `_id`로 `toOwnedObject`(줍기 전이). 변환 실패 항목은 로그를 남기고 건너뛴다(전체를
 *    끊지 않는다). 남는 성공이 없으면 `error{internal}` — 상태 불변. 금화 합산 결과·응답 스탯도 여기서 만든다.
 * 3. 상태 변경 — `room.items`에서 성공분을 참조 동일성(Set)으로 걸러 **같은 배열을 제자리에서** 재구성한다
 *    (`retainInPlace`, 라이브 가변 carve-out, get.ts 헤더). 성공분마다 `splice(indexOf)`를 하면 O(n·m)이라 한 번
 *    훑기로 바꿨고, 방 바닥 배열 참조는 다른 모듈(월드 그래프·몬스터 틱)이 쥐고 있어 새 배열로 바꿔 끼우지 않는다.
 *    소지품은 인벤 순서(`compareInventoryOrder`) 삽입을 차례로 접어 새 배열로 등록(불변), 마킹은 새 문서마다 `markObjectDirty`(삽입 순서) →
 *    금화가 있으면 `markCharacterDirty` 1회. 금화 정산·소지품 삽입은 `모두` 꺼내기와 같은 공용 헬퍼를 쓴다.
 * 4. 통지 — 관찰자 `item:observed{action:'get', itemNames}` → `world:room` 1회(투명 행위자 생략은 공용 헬퍼).
 *
 * 본인 반환: `item:gotAll{items(바닥 순서, 금화 이름 포함), gold(새 소지금|null)}` → `inventory:added`×N(삽입 순서,
 * 그 시점 `index`) → (금화) `character:stats` → `world:room` → (무게·개수 실패가 있었으면) `error{rule_rejected,
 * "가지고 있는것이 너무 무거워…"}`.
 *
 * ## 임무 물건이 섞인 회차
 * 변환까지 성공해 실제로 줍는 항목의 번호만 완료로 기록한다. 금화를 더한 문서에 완료를 얹어 한 문서로 만들고 3의
 * 등록·마킹을 공용 단계(`questCommit.ts`, 캐릭터는 꼬리 이동 1회)로 한다. 본인 반환은 완료마다 `quest:completed`가 맨
 * 앞에 오고, `character:stats`는 금화 유무와 관계없이 한 번이다.
 */

/** 오라클 문구(command2.c:1003·1015). */
const EMPTY_MESSAGE = '여기에는 아무것도 없습니다.'
const HEAVY_MESSAGE = '가지고 있는것이 너무 무거워 더이상 가질 수가 없습니다.'

/**
 * `모두` 줍기가 쓰는 deps — `GetHandlerDeps`의 부분집합을 구조적으로 적는다. get.ts를 import하면(타입이라도)
 * get.ts ↔ getAll.ts 순환이 생긴다.
 */
export type GetAllDeps = ItemObserverDeps &
  RefreshCombatStateDeps & {
    readonly liveRegistry: Pick<LiveCharacterRegistry, 'register'>
    readonly markCharacterDirty: MarkCharacterDirty
    readonly markCharacterDirtyRelocating: MarkCharacterDirty
    readonly markObjectDirty: MarkObjectDirty
    readonly newObjectId: () => string
  }

type GetCommand = Extract<ClientCommand, { type: 'item:get' }>
type TakenOutcome = Extract<GetAllOutcome, { kind: 'taken' }>

/** 줍기로 확정된 항목 — 금화는 문서가 없다. */
interface Picked {
  readonly item: ItemInstance
  readonly doc?: OwnedObject
}

/** 거부 outcome → 문구. 사전 게이트는 단일 줍기와 같은 문구다. */
function rejectMessage(outcome: Exclude<GetAllOutcome, TakenOutcome>): string {
  if (outcome.kind === 'empty') return EMPTY_MESSAGE
  if (outcome.kind === 'all-failed') return HEAVY_MESSAGE
  return getRejectMessage(outcome)
}

/** 일반 물건을 소유 문서로 바꾼다. 실패 항목은 로그 후 뺀다. 상태를 바꾸지 않는다. */
function preparePicked(
  deps: GetAllDeps,
  characterId: string,
  room: RoomNode,
  taken: readonly ItemInstance[],
): readonly Picked[] {
  return taken.flatMap((item): Picked[] => {
    if (item.type === MONEY) return [{ item }]
    const converted = toOwnedObject(item, characterId, deps.newObjectId())
    if (converted.ok) return [{ item, doc: converted.doc }]
    safeLogError(deps.logger)(
      {
        err: converted.error,
        actorId: characterId,
        roomId: room.roomId,
        itemInstanceId: item.instanceId,
      },
      '모두 줍기 소유 문서 변환 실패',
    )
    return []
  })
}

/** 실제로 줍는 임무 물건의 완료를 준비한다. 임무 물건이 없는 회차면 undefined다. 상태를 바꾸지 않는다. */
function prepareQuests(
  deps: GetAllDeps,
  character: Character,
  picked: readonly Picked[],
  now: number,
): PreparedQuestCompletion | undefined {
  const questnums = picked.flatMap(({ item }) => (item.questnum > 0 ? [item.questnum] : []))
  if (questnums.length === 0) return undefined
  return prepareQuestCompletion(deps, character, questnums, now)
}

/** 상태 변경·마킹·통지 — 준비가 끝난 `picked`(1개 이상)로만 부른다. */
function commitGetAll(
  deps: GetAllDeps,
  live: LiveCharacter,
  room: RoomNode,
  picked: readonly Picked[],
  outcome: TakenOutcome,
  now: number,
): readonly ServerEvent[] {
  const docs = picked.flatMap((entry) => (entry.doc === undefined ? [] : [entry.doc]))
  const hasMoney = picked.some((entry) => entry.doc === undefined)
  // 상태를 바꾸기 전에 응답 스탯을 만든다 — 파생이 던져도 방·레지스트리가 바뀌지 않게 한다(pickUpMoney 선례).
  const settled = settleAllGold(live, hasMoney ? outcome.gold : undefined, now)
  const quest = prepareQuests(deps, settled.character, picked, now)
  const { character } = quest ?? settled
  const { inventory, added } = insertAllWithEvents(live.inventory, docs)

  // 상태 변경은 여기서부터다. 방 바닥은 한 번 훑어 제자리에서 줄인다(라이브 가변 carve-out, 헤더 참조).
  const taken = new Set<ItemInstance>(picked.map((entry) => entry.item))
  retainInPlace(room.items, (item) => !taken.has(item))
  if (quest !== undefined) {
    commitQuestCompletion(
      deps,
      { live, character, inventory, addedDocs: docs, deletedIds: [] },
      now,
    )
  } else {
    deps.liveRegistry.register({ ...live, character, inventory })
    for (const doc of docs) deps.markObjectDirty(doc)
    if (hasMoney) deps.markCharacterDirty(character._id, character)
  }

  const itemNames = picked.map((entry) => entry.item.name)
  sendItemObservers(
    deps,
    room,
    character._id,
    { action: 'get', itemNames, containerName: null, amount: null, wearflag: null },
    { roomView: true },
  )
  return [
    ...(quest === undefined ? [] : questCompletedEvents('getAll', quest.experiences)),
    { type: 'item:gotAll', items: itemNames, gold: settled.gold },
    ...added,
    ...(quest === undefined ? settled.stats : [quest.stats]),
    roomViewFor(deps, room, character._id),
  ]
}

/**
 * `모두` 줍기 처리. `live`는 은신 해제가 끝난 엔트리, `flags`는 그 엔트리로 1회 합성한 관찰자 flags다.
 */
export function handleGetAll(
  deps: GetAllDeps,
  live: LiveCharacter,
  room: RoomNode,
  command: GetCommand,
  flags: string,
  now: number,
): HandlerResult {
  const outcome = planGetAll({
    room,
    observerFlags: flags,
    observerClass: live.character.class,
    gold: live.character.gold,
    carrier: carryState(live, flags),
    filter: command.target,
    isQuestDone: (questnum) => isQuestCompleted(live.character, questnum),
  })
  if (outcome.kind !== 'taken') {
    return makeErrorEvent('rule_rejected', rejectMessage(outcome), command.id)
  }

  const picked = preparePicked(deps, live.character._id, room, outcome.taken)
  // `planGetAll`은 같은 틱의 `room.items` 원소를 돌려주므로 위치 불일치는 불변식 위반이다 — 상태 변경 전에 막는다.
  const onFloor = new Set(room.items)
  if (picked.length === 0 || picked.some((entry) => !onFloor.has(entry.item))) {
    return makeErrorEvent('internal', '주운 아이템을 소지품으로 옮길 수 없습니다', command.id)
  }

  const events = commitGetAll(deps, live, room, picked, outcome, now)
  if (!outcome.tooHeavy) return events
  return [...events, makeErrorEvent('rule_rejected', HEAVY_MESSAGE, command.id)]
}
