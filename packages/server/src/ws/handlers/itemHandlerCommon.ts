import {
  objectSchema,
  type Character,
  type ObjectInstance,
  type OwnedObject,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { DropSelector } from '../../items/drop.js'
import { pickupMoney } from '../../economy/moneyService.js'
import { insertAllByInventoryOrder } from '../../items/inventoryOrder.js'
import { MONEY } from '../../items/taxonomy.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { makeErrorEvent } from '../serverEvent.js'
import { safeLogError, type IsolateLogger } from '../isolate.js'

/**
 * 아이템 명령 핸들러(줍기·버리기·`냥` 버리기·넣기·꺼내기와 각 `모두`) 공용 조각.
 *
 * 핸들러마다 따로 두던 반환 타입 별칭·라이브 조회+방 해석 앞부분·소지품 제거·지목 접기·라이브 가변 배열 제자리
 * 재구성·새 컨테이너 문서 사전 검증·`모두` 줍기/꺼내기 공통 정산(금화 합산·소지품 삽입)을 한 곳에 모은다. 의존은 타입·순수 함수·`serverEvent`뿐이고 핸들러 모듈·`itemCommandDeps`를 import하지
 * 않는다 — deps는 필요한 필드만 구조적으로 받아 순환 의존을 만들지 않는다.
 */

/** 핸들러 반환 타입 — 라우터 `CommandHandler` 반환과 같다. */
export type HandlerResult = ServerEvent | readonly ServerEvent[]

/** 라이브 조회·방 해석에 필요한 deps 부분. */
export interface LiveScopeDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
}

/** 라이브 조회·방 해석 결과 — 실패면 그대로 돌려줄 `error{internal}`(조립 오류)를 싣는다. */
export type LiveScope =
  | { readonly ok: true; readonly live: LiveCharacter; readonly room: RoomNode }
  | { readonly ok: false; readonly error: ServerEvent }

/**
 * 행위자의 라이브 엔트리와 현재 방을 차례로 찾는다. 세션 액터는 항상 등록돼 있고 방 안에 있으므로 둘 중 하나라도
 * 없으면 조립 오류다 — 게임 규칙 거부와 구분해 `error{internal}`(correlationId 반향)로 끝낸다.
 */
export function resolveLiveScope(
  deps: LiveScopeDeps,
  characterId: string,
  correlationId: string | undefined,
): LiveScope {
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) {
    return {
      ok: false,
      error: makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', correlationId),
    }
  }
  const room = deps.resolveRoom(characterId)
  if (room === undefined) {
    return {
      ok: false,
      error: makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', correlationId),
    }
  }
  return { ok: true, live, room }
}

/** 소지품에서 그 참조들을 뺀 새 배열(참조 동일성, 한 번 훑기). */
export function withoutObjects(
  inventory: readonly ObjectInstance[],
  objects: readonly ObjectInstance[],
): ObjectInstance[] {
  const removed = new Set(objects)
  return inventory.filter((instance) => !removed.has(instance))
}

/** 소지품에서 그 참조를 뺀 새 배열. */
export function withoutObject(
  inventory: readonly ObjectInstance[],
  object: ObjectInstance,
): ObjectInstance[] {
  return inventory.filter((instance) => instance !== object)
}

/**
 * 와이어 지목 필드(`objectId`·`target`+`ordinal`)를 소지품 selector로 접는다. 둘 다 없거나 둘 다 있으면 undefined.
 * 버리기의 버릴 물건과 넣기의 넣을 물건 지목이 같은 형태라 공유한다.
 */
export function toDropSelector(fields: {
  readonly objectId?: string
  readonly target?: string
  readonly ordinal?: number
}): DropSelector | undefined {
  const { objectId, target, ordinal } = fields
  if (ordinal !== undefined && target === undefined) return undefined
  if (target !== undefined && objectId === undefined) {
    return ordinal === undefined
      ? { kind: 'name', query: target }
      : { kind: 'name', query: target, ordinal }
  }
  if (objectId !== undefined && target === undefined) return { kind: 'object', objectId }
  return undefined
}

/**
 * 라이브 가변 배열을 **제자리에서** 재구성한다 — `keep`을 통과한 원소만 원래 순서대로 남긴다.
 *
 * 라이브 월드 그래프의 가변 배열(`room.items`, 바닥 컨테이너 `contains`) 전용 carve-out 헬퍼다. 다른 모듈이 같은
 * 배열 참조를 쥐고 있으므로 새 배열로 바꿔 끼우지 않고 같은 배열을 고친다. 원소마다 `splice(indexOf)`를 하면
 * O(n·m)이고, `splice(0, len, ...rest)`는 원소 수만큼 인자를 펼쳐 큰 배열에서 호출 스택 한도에 걸릴 수 있어,
 * 쓰기 위치를 앞으로 당기는 한 번 훑기(O(n))로 고친다.
 */
export function retainInPlace<T>(array: T[], keep: (value: T) => boolean): void {
  let write = 0
  for (const value of array) {
    if (!keep(value)) continue
    array[write] = value
    write += 1
  }
  array.length = write
}

/**
 * 상태를 바꾸기 전에 새 소유 컨테이너 문서가 저장 스키마(`objectSchema`)를 통과하는지 본다 — 통과하지 못하면 로그를
 * 남기고 false. 저장 마킹(`markObjectDirty`)도 같은 검증을 하지만 그때는 이미 라이브 상태가 바뀐 뒤라, 넣기
 * 핸들러는 준비 단계에서 먼저 막아 거부가 상태를 바꾸지 않게 한다(꺼내기 `toOwnedFromContained` 실패 선례).
 */
export function isStorableObject(
  logger: IsolateLogger,
  doc: ObjectInstance,
  context: { readonly actorId: string; readonly roomId: number },
  failureMessage = '컨테이너 문서 검증 실패',
): boolean {
  const parsed = objectSchema.safeParse(doc)
  if (parsed.success) return true
  safeLogError(logger)({ err: parsed.error, ...context, objectId: doc._id }, failureMessage)
  return false
}

/** `모두` 줍기·꺼내기의 금화 정산 결과. */
export interface AllGoldSettlement {
  /** 금화를 더한 새 캐릭터 문서(금화가 없으면 소지금 그대로인 새 객체). */
  readonly character: Character
  /** 새 소지금 — 금화를 집지 않았으면 null(결과 이벤트 `gold` 필드 그대로). */
  readonly gold: number | null
  /** 금화를 집었으면 `character:stats` 1개, 아니면 빈 배열. */
  readonly stats: readonly ServerEvent[]
}

/**
 * `모두` 줍기·꺼내기 공통 — 집은 금화 합계(`moneyTotal`, 없으면 undefined)를 `pickupMoney`로 더한 새 캐릭터 문서와
 * 응답 스탯을 만든다. 상태를 바꾸기 전에 부른다 — 스탯 파생이 던져도 방·컨테이너·레지스트리가 바뀌지 않는다.
 */
export function settleAllGold(
  live: LiveCharacter,
  moneyTotal: number | undefined,
  now: number,
): AllGoldSettlement {
  if (moneyTotal === undefined) {
    return { character: { ...live.character }, gold: null, stats: [] }
  }
  const { goldAfter } = pickupMoney(live.character.gold, {
    objnum: 0,
    type: MONEY,
    value: moneyTotal,
  })
  const character: Character = { ...live.character, gold: goldAfter }
  return { character, gold: goldAfter, stats: [characterStatsEvent(character, now)] }
}

/**
 * 새 소유 문서들을 인벤 순서 위치에 차례로 넣은 새 소지품과, 삽입마다 그 시점 위치를 실은 `inventory:added`
 * 이벤트(삽입 순서)를 돌려준다. 순수 함수다.
 */
export function insertAllWithEvents(
  inventory: readonly ObjectInstance[],
  docs: readonly OwnedObject[],
): { readonly inventory: ObjectInstance[]; readonly added: readonly ServerEvent[] } {
  const result = insertAllByInventoryOrder<ObjectInstance>(inventory, docs)
  const added = result.inserted.map(({ doc, index }): ServerEvent => ({
    type: 'inventory:added',
    item: toInventoryItemView(doc),
    index,
  }))
  return { inventory: result.inventory, added }
}
