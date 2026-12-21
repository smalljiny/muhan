/**
 * 상점 거래의 상태 변경과 write-behind 마킹(스펙 §3.5 "더하는 쪽 먼저", D5·D8).
 *
 * | 명령 | 등록·마킹 순서 | 반환 이벤트 |
 * |---|---|---|
 * | 사 | 인벤 삽입+금화 차감 register → `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`(꼬리 이동) | `inventory:added`, `character:stats` |
 * | 팔아 | 금화 가산+인벤 제거 register → `markCharacterDirty` → `markObjectDeleted` | `inventory:removed`, `character:stats` |
 * | 수리 성공 | 물건 갱신+금화 차감 register → `markObjectDirty` → `markCharacterDirtyRelocating`(꼬리 이동) | `inventory:updated`, `character:stats` |
 * | 수리 파손 | 인벤 제거 register(금화 불변) → `markObjectDeleted` | `inventory:removed` |
 *
 * 본인 결과 `shop:result`와 관찰 통지는 호출부(상점 명령 핸들러)가 덧붙인다. `character:stats`는 register
 * **전에** 새 문서로 만든다 — 파생(resolveHpMax 등)이 던져도 레지스트리가 바뀌지 않게 한다(`get.ts` pickUpMoney 선례).
 * 기존 캐릭터 문서·인벤 배열·물건 문서는 바꾸지 않고 새 객체로 교체한다. 창고 방 `items`와 창고 물건은 건드리지
 * 않는다(상점은 복제·무소진).
 *
 * "더하는 쪽 먼저"는 이번 호출의 마킹 순서다. 빠지는 쪽은 꼬리 이동 seam(save-policy D8)으로 마킹한다 — 팔아·수리
 * 파손의 툼스톤(`markObjectDeleted`)과 사·수리의 금화 차감 캐릭터(`markCharacterDirtyRelocating`)다. 이동·
 * health-pulse·은신 해제가 같은 flush에서 캐릭터 키를 먼저 남겨도 그 키를 꼬리로 옮겨, 물건 write가 금화가 빠진
 * 캐릭터 write보다 먼저 시도된다. 팔아의 금화 가산은 더하는 쪽이라 일반 `markCharacterDirty`다.
 *
 * 보장 범위는 tracker 대기 단계에서 명령 하나 안의 순서다. 같은 flush의 팔아(X) → 사(Y)는 앞 명령의 X 툼스톤이
 * Y보다 앞에 남고, 큐 단계 적체·재시도 소진·두 write 사이 중단은 이 순서로 막지 못한다(스펙 잔여 위험).
 *
 * 전제: `object`는 같은 `live` 스냅샷의 인벤에서 해석한 참조다(인벤 제거 `withoutObject`가 참조 비교다).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */

import type { Character, ItemInstance, ObjectInstance, ServerEvent } from 'shared'
import type { RepairItem } from '../../economy/shopService.js'
import { buyTransition, type FlagTransition } from '../../items/flagTransitions.js'
import { OENCHA } from '../../items/flags.js'
import { replaceById } from '../../items/containerContents.js'
import { insertByInventoryOrder } from '../../items/inventoryOrder.js'
import { toOwnedObject } from '../../items/toOwnedObject.js'
import { F_CLR } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { ShopHandlerDeps } from '../shopDeps.js'
import { isStorableObject, withoutObject } from './itemHandlerCommon.js'

/** 상태 변경에 필요한 deps 부분. */
export type ShopTradeDeps = Pick<
  ShopHandlerDeps,
  | 'liveRegistry'
  | 'markCharacterDirty'
  | 'markCharacterDirtyRelocating'
  | 'markObjectDirty'
  | 'markObjectDeleted'
  | 'newObjectId'
  | 'logger'
>

/** 사·수리 결과 — 저장 문서 검증이 실패하면 상태를 바꾸지 않고 `error{internal}`을 싣는다. */
export type ShopApplyResult =
  | { readonly ok: true; readonly events: readonly ServerEvent[] }
  | { readonly ok: false; readonly error: ServerEvent }

/** 구입 호출 경로 — 로그 문맥 구분용. */
export type BuySource = 'shop' | 'merchant' | 'forge'

/** `applyBuy` 선택 인자 — 플래그 전이와 로그 문맥(호출 경로)을 함께 받는다. */
export interface ApplyBuyOptions {
  /** 소유 문서 플래그 전이. 기본 `buyTransition`(방 상점). 몬스터 상점은 항등 `purchaseTransition`. */
  readonly transition?: FlagTransition
  /** 호출 경로. 기본 `'shop'`. */
  readonly source?: BuySource
}

/** 소유 문서 변환 실패 로그 문구 — 방 상점 문구는 기존 검색어를 그대로 둔다(D1a). */
const BUY_CONVERT_FAILURE_MESSAGES: Readonly<Record<BuySource, string>> = {
  shop: '사 소유 문서 변환 실패',
  merchant: '몬스터 상점 구입 소유 문서 변환 실패',
  forge: '대장간 무기 제작 소유 문서 변환 실패',
}

/**
 * 사 — 창고 물건을 내용물 없이 복제해(`contains: []`, D5) 새 `_id`·기본 `buyTransition`(OPERM2·OPERMT·OTEMPP 해제)으로
 * 소유 문서를 만들고, 인벤 정렬 위치 삽입과 금화 차감(`goldAfter`)을 한 번에 등록한다.
 *
 * 몬스터 상점 구입도 같은 등록·마킹 순서를 쓴다 — `stockItem`에 템플릿으로 만든 새 물건을, 옵션 객체에
 * `{ transition: purchaseTransition, source: 'merchant' }`를 넘긴다(원본 구입은 플래그를 바꾸지 않는다, 몬스터
 * 상점 스펙 D7). `source`는 소유 문서 변환 실패 로그의 문구와 구조화 필드로만 쓴다.
 */
export function applyBuy(
  deps: ShopTradeDeps,
  live: LiveCharacter,
  purchase: { readonly stockItem: ItemInstance; readonly goldAfter: number },
  now: number,
  correlationId?: string,
  options: ApplyBuyOptions = {},
): ShopApplyResult {
  const { transition = buyTransition, source = 'shop' } = options
  const characterId = live.character._id
  const { stockItem, goldAfter } = purchase
  const converted = toOwnedObject(
    { ...stockItem, contains: [] },
    characterId,
    deps.newObjectId(),
    transition,
  )
  if (!converted.ok) {
    safeLogError(deps.logger)(
      { err: converted.error, actorId: characterId, itemInstanceId: stockItem.instanceId, source },
      BUY_CONVERT_FAILURE_MESSAGES[source],
    )
    return {
      ok: false,
      error: makeErrorEvent('internal', '산 물건을 소지품으로 옮길 수 없습니다', correlationId),
    }
  }
  const { doc } = converted
  const character: Character = { ...live.character, gold: goldAfter }
  const statsEvent = characterStatsEvent(character, now)
  const { inventory, index } = insertByInventoryOrder(live.inventory, doc)

  // 더하는 쪽(새 소유 문서) 먼저, 빠지는 쪽(금화 차감 캐릭터)은 꼬리 이동으로 나중.
  deps.liveRegistry.register({ ...live, character, inventory })
  deps.markObjectDirty(doc)
  deps.markCharacterDirtyRelocating(characterId, character)

  return {
    ok: true,
    events: [{ type: 'inventory:added', item: toInventoryItemView(doc), index }, statsEvent],
  }
}

/** 팔아 — 금화 가산(`goldAfter`)과 인벤 제거를 한 번에 등록하고, 캐릭터 먼저·툼스톤 나중으로 마킹한다. */
export function applySell(
  deps: ShopTradeDeps,
  live: LiveCharacter,
  sale: { readonly object: ObjectInstance; readonly goldAfter: number },
  now: number,
): readonly ServerEvent[] {
  const { object, goldAfter } = sale
  const character: Character = { ...live.character, gold: goldAfter }
  const statsEvent = characterStatsEvent(character, now)

  deps.liveRegistry.register({
    ...live,
    character,
    inventory: withoutObject(live.inventory, object),
  })
  // 더하는 쪽(금화) 먼저, 지우는 쪽(툼스톤) 나중(D8).
  deps.markCharacterDirty(character._id, character)
  deps.markObjectDeleted(object._id)

  return [{ type: 'inventory:removed', ids: [object._id] }, statsEvent]
}

/** 수리 성공 입력 — 수리 대상 문서와 `shopService.repair` 성공 결과(파손이 아니므로 `item`이 있다). */
export interface RepairOutcome {
  readonly object: ObjectInstance
  readonly goldAfter: number
  readonly downgraded: boolean
  readonly item: RepairItem
}

/** 검증을 통과한 수리 결과 — 갱신 문서와 차감 뒤 금화. `applyRepair`만 이 값을 받는다. */
export interface PreparedRepair {
  readonly updated: ObjectInstance
  readonly goldAfter: number
}

/** 수리 검증 결과 — 갱신 문서가 저장 스키마를 통과하지 못하면 `error{internal}`을 싣는다. */
export type PrepareRepairResult =
  | { readonly ok: true; readonly prepared: PreparedRepair }
  | { readonly ok: false; readonly error: ServerEvent }

/**
 * 수리 성공 준비 — 물건 문서를 새 객체로 갱신하고(shotscur·shotsmax·armor·pdice·adjustment, 하향이면 OENCHA 해제)
 * 저장 스키마로 검증한다. 상태는 바꾸지 않는다. 핸들러가 건넴 관찰 통지(c8:259)보다 먼저 불러, 저장할 수 없는
 * 수리는 관찰자에게 아무것도 보내기 전에 막는다.
 */
export function prepareRepair(
  logger: ShopTradeDeps['logger'],
  live: LiveCharacter,
  outcome: RepairOutcome,
  correlationId?: string,
): PrepareRepairResult {
  const { object, goldAfter, downgraded, item } = outcome
  const updated: ObjectInstance = {
    ...object,
    shotscur: item.shotscur,
    shotsmax: item.shotsmax,
    armor: item.armor,
    pdice: item.pdice,
    adjustment: item.adjustment,
    flags: downgraded ? F_CLR(object.flags, OENCHA) : object.flags,
  }
  // markObjectDirty도 objectSchema로 검증하지만 그때는 이미 등록된 뒤라, 등록 전에 막아 상태를 바꾸지 않는다.
  const context = { actorId: live.character._id, roomId: live.character.currentRoom }
  if (!isStorableObject(logger, updated, context, '수리 문서 검증 실패')) {
    return {
      ok: false,
      error: makeErrorEvent('internal', '수리한 물건을 저장할 수 없습니다', correlationId),
    }
  }
  return { ok: true, prepared: { updated, goldAfter } }
}

/**
 * 수리 성공 — 검증된 갱신 문서를 같은 인벤 위치에 교체하고 금화 차감과 함께 등록한다. `_id`가 같아 인벤 정렬
 * 순서는 바뀌지 않는다.
 */
export function applyRepair(
  deps: Pick<ShopTradeDeps, 'liveRegistry' | 'markObjectDirty' | 'markCharacterDirtyRelocating'>,
  live: LiveCharacter,
  prepared: PreparedRepair,
  now: number,
): readonly ServerEvent[] {
  const { updated, goldAfter } = prepared
  const character: Character = { ...live.character, gold: goldAfter }
  const statsEvent = characterStatsEvent(character, now)

  deps.liveRegistry.register({
    ...live,
    character,
    inventory: replaceById(live.inventory, updated),
  })
  // 더하는 쪽(수리한 물건) 먼저, 빠지는 쪽(금화 차감 캐릭터)은 꼬리 이동으로 나중.
  deps.markObjectDirty(updated)
  deps.markCharacterDirtyRelocating(character._id, character)

  return [{ type: 'inventory:updated', items: [toInventoryItemView(updated)] }, statsEvent]
}

/** 수리 파손 — 금화는 그대로(선차감 환불, net 0) 두고 인벤에서 빼 등록한 뒤 툼스톤을 마킹한다. */
export function applyRepairBroken(
  deps: Pick<ShopTradeDeps, 'liveRegistry' | 'markObjectDeleted'>,
  live: LiveCharacter,
  object: ObjectInstance,
): readonly ServerEvent[] {
  deps.liveRegistry.register({ ...live, inventory: withoutObject(live.inventory, object) })
  deps.markObjectDeleted(object._id)

  return [{ type: 'inventory:removed', ids: [object._id] }]
}
