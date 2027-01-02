import type { ItemInstance, ObjectInstance, RoomNode } from 'shared'
import { resolveRoomItem, resolveRoomItemById } from '../world/roomTargetResolvers.js'
import { resolveUnwornObject, resolveWornObject } from './carriedTargetResolver.js'

/**
 * 컨테이너 지목 해석 — 넣기·꺼내기(단일·`모두`)가 공유한다(스펙 §3.3 "컨테이너 탐색만 소지품(미착용) → 방 바닥 →
 * 착용품 순"). 오라클 `drop` 2인자 분기(command2.c:1352-1370), `get` 2인자 분기(818-840)와 같은 탐색이다.
 *
 * ```c
 * cnt_ptr = find_obj(ply_ptr, ply_ptr->first_obj, cmnd->str[2], cmnd->val[2]);
 * if(!cnt_ptr)
 *     cnt_ptr = find_obj(ply_ptr, rom_ptr->first_obj, cmnd->str[2], cmnd->val[2]);
 * if(!cnt_ptr || !cmnd->val[2]) {
 *     for(n=0; n<MAXWEAR; n++) { ... EQUAL(ply_ptr->ready[n], cmnd->str[2]) ... }
 * }
 * ```
 *
 * - 이름 지목: 단계마다 `match`가 따로라 서수를 0부터 다시 센다 — 미착용 소지품은 `resolveUnwornObject`(OINVIS는
 *   PDINVI 관찰자만), 방 바닥은 `resolveRoomItem`(같은 게이트), 착용 슬롯은 `resolveWornObject`(게이트 없음).
 *   서수 0(`!val` 갈래)은 와이어 스키마(`containerOrdinal >= 1`)가 막아 다루지 않는다.
 * - 소지품 id 지목(`containerObjectId`): 착용 포함 전 소지품에서 `_id` 일치. 착용 여부로 `carried`·`worn`을 가른다.
 *   가시성 게이트가 없다(클라 소지품 목록에서 온 본인 소지품 id — `resolveUnwornObjectById`와 같은 근거).
 * - 바닥 id 지목(`containerInstanceId`): `resolveRoomItemById`(OINVIS 게이트, 숨은 물건(OHIDDN)은 PDINVI여도 거름).
 *
 * OCONTN 여부는 보지 않는다 — 그 판정(`not-container`)은 호출부 게이트 순서에 속한다. 순수 함수다 — 반환하는
 * `container`는 입력 소지품·`room.items` 원소 참조 그대로다(호출부가 참조로 교체·제자리 변경한다).
 */

/** 컨테이너 지목 — 이름(+서수, 생략 시 1)·소지품 `_id`·바닥 instanceId 중 하나. */
export type ContainerSelector =
  | { readonly kind: 'name'; readonly query: string; readonly ordinal?: number }
  | { readonly kind: 'object'; readonly objectId: string }
  | { readonly kind: 'floor'; readonly instanceId: string }

/** 해석된 컨테이너 — 소지·착용은 소유 문서, 바닥은 방 바닥 아이템이다. */
export type ContainerTarget =
  | { readonly location: 'carried'; readonly container: ObjectInstance }
  | { readonly location: 'worn'; readonly container: ObjectInstance }
  | { readonly location: 'floor'; readonly container: ItemInstance }

export interface ContainerInput {
  /** 행위자의 전 소지품(착용·미착용 혼재). */
  readonly inventory: readonly ObjectInstance[]
  readonly room: RoomNode
  readonly selector: ContainerSelector
  /** 관찰자 P-flag hex 스냅샷 — OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
}

/** 와이어 컨테이너 지목 필드. */
export interface ContainerFields {
  readonly containerObjectId?: string
  readonly containerInstanceId?: string
  readonly containerTarget?: string
  readonly containerOrdinal?: number
}

/**
 * 와이어 컨테이너 지목 필드를 selector로 접는다. 정확히 하나가 아니거나 서수가 이름 없이 오면 `undefined`
 * (스키마 refine `hasExactlyOneContainer`가 막아 라이브 도달 불가 — 핸들러가 bad_payload로 돌린다).
 */
export function toContainerSelector(fields: ContainerFields): ContainerSelector | undefined {
  const { containerObjectId, containerInstanceId, containerTarget, containerOrdinal } = fields
  const present = [containerObjectId, containerInstanceId, containerTarget].filter(
    (field) => field !== undefined,
  )
  if (present.length !== 1) return undefined
  if (containerTarget !== undefined) {
    return containerOrdinal === undefined
      ? { kind: 'name', query: containerTarget }
      : { kind: 'name', query: containerTarget, ordinal: containerOrdinal }
  }
  if (containerOrdinal !== undefined) return undefined
  if (containerObjectId !== undefined) return { kind: 'object', objectId: containerObjectId }
  return containerInstanceId === undefined
    ? undefined
    : { kind: 'floor', instanceId: containerInstanceId }
}

/** 소유 문서 컨테이너를 착용 여부로 위치를 붙인다. */
function owned(container: ObjectInstance): ContainerTarget {
  return container.equipped ? { location: 'worn', container } : { location: 'carried', container }
}

/** 이름 지목 — 미착용 소지품 → 방 바닥 → 착용 슬롯, 단계마다 서수를 다시 센다. */
function resolveByName(
  input: ContainerInput,
  query: string,
  ordinal: number,
): ContainerTarget | undefined {
  const { inventory, room, observerFlags } = input
  const carried = resolveUnwornObject(inventory, query, observerFlags, ordinal)
  if (carried !== undefined) return owned(carried.instance)
  const floor = resolveRoomItem(room, query, observerFlags, ordinal)
  if (floor !== undefined) return { location: 'floor', container: floor }
  const worn = resolveWornObject(inventory, query, ordinal)
  return worn === undefined ? undefined : owned(worn.instance)
}

/** 컨테이너를 찾는다. 못 찾으면 `undefined`. */
export function resolveContainer(input: ContainerInput): ContainerTarget | undefined {
  const { selector } = input
  switch (selector.kind) {
    case 'name':
      return resolveByName(input, selector.query, selector.ordinal ?? 1)
    case 'object': {
      const found = input.inventory.find((instance) => instance._id === selector.objectId)
      return found === undefined ? undefined : owned(found)
    }
    case 'floor': {
      const found = resolveRoomItemById(input.room, selector.instanceId, input.observerFlags)
      return found === undefined ? undefined : { location: 'floor', container: found }
    }
  }
}
