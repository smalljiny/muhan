import type { ObjectInstance } from 'shared'
import { resolveUnwornTarget, type DropSelector } from './drop.js'
import {
  resolveWornObjectById,
  resolveWornObjectVisible,
  wornBySlot,
  wornInSlotOrder,
} from './carriedTargetResolver.js'
import { isCursed } from './flags.js'
import {
  holdGate,
  readyGate,
  wearGate,
  HOLD_GATE_REJECT_CODES,
  READY_GATE_REJECT_CODES,
  WEAR_GATE_REJECT_CODES,
  type HoldGateRejectCode,
  type HoldOutcome,
  type ReadyGateRejectCode,
  type ReadyOutcome,
  type WearActor,
  type WearGateRejectCode,
  type WearOutcome,
  type OccupiedRejectCode,
} from './wear.js'
import { isBoundOwner } from './wearActor.js'

export { isWearAllAcSkip, planWearAll, type WearAllInput } from './equipAll.js'

/**
 * 착용 계열 명령 순수 판정 — 지목·게이트·결과 조립(스펙 §3.3). 상태를 바꾸지 않고 판정 결과만 돌려준다. 소지품
 * 교체·소각·마킹·전송은 핸들러(`ws/handlers/wear.ts`·`remove.ts`)와 공용 조각(`ws/handlers/equipCommon.ts`)이
 * 결과를 보고 한다.
 *
 * 거부는 코드로 돌려준다. 원문(아이템 이름·점유물·입력·조사)은 연결 계층 문구 표(`ws/handlers/equipMessages.ts`)가
 * 만든다. 명령별 코드 = 게이트 코드(`wear.ts`) ∪ 명령 수준 코드(여기).
 */

// ── 입어 ────────────────────────────────────────────────────────────────────

/** 입어 명령 수준 거부 코드 — 이름 지목 실패(입력 보간)·id 지목 실패(D17). */
export const WEAR_COMMAND_REJECT_CODES = ['not-found-name', 'not-found-id'] as const
export type WearCommandRejectCode = (typeof WEAR_COMMAND_REJECT_CODES)[number]

/**
 * `모두` 착용 거부 코드 — 입을 것이 없음(command3.c:475). 단일 착용 판정(`resolveWear`)은 이 코드를 내지 않으므로
 * 지목 실패 코드와 따로 둔다.
 */
export const WEAR_ALL_REJECT_CODES = ['nothing-to-wear'] as const
export type WearAllRejectCode = (typeof WEAR_ALL_REJECT_CODES)[number]

/** 입어 거부 코드 전부 — 게이트 코드 ∪ 명령 수준 코드 ∪ `모두` 코드. 문구 표와 그 테스트가 이 배열을 본다. */
export const WEAR_REJECT_CODES = [
  ...WEAR_GATE_REJECT_CODES,
  ...WEAR_COMMAND_REJECT_CODES,
  ...WEAR_ALL_REJECT_CODES,
] as const
export type WearRejectCode = WearGateRejectCode | WearCommandRejectCode | WearAllRejectCode

/** `resolveWear` 입력 — 관찰자 flags는 호출부가 `composeCharacterFlags`로 합성해 넘긴다. */
export interface WearInput {
  /** 입는 사람의 전 소지품(착용·미착용 혼재). 점유 슬롯도 여기서 만든다. */
  readonly inventory: readonly ObjectInstance[]
  readonly selector: DropSelector
  /** 관찰자 P-flag hex — 이름 지목의 OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  readonly actor: WearActor
}

type OccupiedOutcome = Extract<WearOutcome, { readonly code: OccupiedRejectCode }>
type OtherOutcome = Exclude<WearOutcome, OccupiedOutcome>

/**
 * 착용 판정 결과:
 * - 지목 실패 — `{kind:'rejected', code:'not-found-name'|'not-found-id'}`(대상 없음).
 * - 게이트 결과 — `wearGate` 결과에 지목한 원본 문서 `target`을 붙인다. 점유 거부는 그 슬롯의 착용품 `occupant`도 싣는다.
 */
export type WearResolution =
  | { readonly kind: 'rejected'; readonly code: WearCommandRejectCode }
  | (OtherOutcome & { readonly target: ObjectInstance })
  | (OccupiedOutcome & { readonly target: ObjectInstance; readonly occupant: ObjectInstance })

/**
 * 미착용 소지품 하나의 착용을 판정한다 — 오라클 `wear`(command3.c:47-221).
 *
 * 1. 지목 — `resolveUnwornTarget`(이름은 OINVIS 게이트, id는 게이트 없음 — #224 선례). 착용품은 대상이 아니다.
 * 2. 점유 슬롯 — 라이브 소지품의 `isSlotted` 착용품에서 만든다(범위 밖 slot 문서는 `ready[]`에 자리가 없다).
 * 3. `wearGate` — 결과를 그대로 전달하고, 점유 거부에는 점유 아이템 문서를 붙인다(문구 `<점유물>`).
 *
 * 순수 함수 — 입력을 변형하지 않는다. `target`은 입력 `inventory`의 원소 참조 그대로다.
 */
export function resolveWear(input: WearInput): WearResolution {
  const target = resolveUnwornTarget(input.inventory, input.selector, input.observerFlags)
  if (target === undefined) {
    const code = input.selector.kind === 'name' ? 'not-found-name' : 'not-found-id'
    return { kind: 'rejected', code }
  }

  const worn = wornBySlot(input.inventory)
  const outcome = wearGate({
    ...target,
    instance: target,
    occupiedSlots: new Set(worn.keys()),
    actor: input.actor,
  })
  return withTarget(outcome, target, worn)
}

/**
 * 게이트 결과에 지목한 원본 `target`을 붙인다. 점유 코드만 `slot`을 싣는다(GateRejection)므로 `'slot' in outcome`이면
 * 그 슬롯의 착용품 `occupant`도 붙인다 — 점유 판별을 코드 목록 대신 slot 유무 하나로 한다.
 */
function withTarget<O extends { readonly kind: string }>(
  outcome: O,
  target: ObjectInstance,
  worn: ReadonlyMap<number, ObjectInstance>,
): WithTarget<O> {
  // 조건부 타입을 구현이 직접 증명하지 못해 단언한다 — 분기와 타입이 같은 `slot` 유무 하나로 갈린다.
  if (outcome.kind === 'rejected' && 'slot' in outcome && typeof outcome.slot === 'number') {
    return { ...outcome, target, occupant: occupantIn(worn, outcome.slot) } as WithTarget<O>
  }
  return { ...outcome, target } as WithTarget<O>
}

/** `withTarget` 결과 타입 — `slot`을 싣는 점유 거부는 `occupant`도 갖는다(분배 조건부). */
type WithTarget<O> = O extends { readonly slot: number }
  ? O & { readonly target: ObjectInstance; readonly occupant: ObjectInstance }
  : O & { readonly target: ObjectInstance }

/** 점유 거부 슬롯의 착용품 — 점유 슬롯을 같은 지도에서 만들었으므로 항상 있다(없으면 게이트·지도 불변식 위반). */
function occupantIn(worn: ReadonlyMap<number, ObjectInstance>, slot: number): ObjectInstance {
  const occupant = worn.get(slot)
  if (occupant === undefined) throw new Error(`점유 슬롯 ${slot}의 착용품이 없다`)
  return occupant
}

// ── 벗어 ────────────────────────────────────────────────────────────────────

/**
 * 벗어 거부 코드 — 단일 지목 실패(`not-worn`, 이름·id 같은 문구 D17)·저주(`cursed`)·`모두` 빈 결과(`nothing-worn`).
 * 벗기에는 게이트 코드가 없다. 문구 표와 그 테스트가 이 배열을 본다.
 */
export const REMOVE_REJECT_CODES = ['not-worn', 'cursed', 'nothing-worn'] as const
export type RemoveRejectCode = (typeof REMOVE_REJECT_CODES)[number]

/** `resolveRemove` 입력 — 관찰자 flags는 호출부가 `composeCharacterFlags`로 합성해 넘긴다. */
export interface RemoveInput {
  /** 벗는 사람의 전 소지품(착용·미착용 혼재). `isSlotted` 착용품만 대상이다. */
  readonly inventory: readonly ObjectInstance[]
  readonly selector: DropSelector
  /** 관찰자 P-flag hex — 이름 지목의 OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
}

/**
 * 단일 벗기 판정 결과:
 * - 지목 실패 — `{kind:'rejected', code:'not-worn'}`(대상 없음).
 * - 저주 — `{kind:'rejected', code:'cursed', target}`.
 * - 벗김 — 미착용 새 문서 `object`(`equipped:false, slot:null`)와 지목한 원본 `target`.
 */
export type RemoveResolution =
  | { readonly kind: 'rejected'; readonly code: 'not-worn' }
  | { readonly kind: 'rejected'; readonly code: 'cursed'; readonly target: ObjectInstance }
  | { readonly kind: 'removed'; readonly object: ObjectInstance; readonly target: ObjectInstance }

/** 착용품을 미착용 새 문서로 — 오라클 `F_CLR(OWEARS)`·`ready[i] = 0`을 `equipped`·`slot`으로 대신한다. */
function unequip(doc: ObjectInstance): ObjectInstance {
  return { ...doc, equipped: false, slot: null }
}

/**
 * 착용품 하나의 벗기를 판정한다 — 오라클 `remove_obj`(command3.c:514-541).
 *
 * 1. 지목 — id는 착용품 `_id` 완전 일치(게이트 없음), 이름은 슬롯 순서 착용품에서 OINVIS 게이트(PDINVI 예외)를
 *    매칭 앞에 건 뒤 이름·서수(D9). 없으면 `not-worn`.
 * 2. 저주 — OCURSE면 `cursed`(command3.c:537-540).
 *
 * 순수 함수 — 입력을 변형하지 않는다. `target`은 입력 `inventory`의 원소 참조 그대로다.
 */
export function resolveRemove(input: RemoveInput): RemoveResolution {
  const { inventory, selector } = input
  const pair =
    selector.kind === 'object'
      ? resolveWornObjectById(inventory, selector.objectId)
      : resolveWornObjectVisible(
          inventory,
          selector.query,
          input.observerFlags,
          selector.ordinal ?? 1,
        )
  if (pair === undefined) return { kind: 'rejected', code: 'not-worn' }

  const target = pair.instance
  if (isCursed(target.flags)) return { kind: 'rejected', code: 'cursed', target }
  return { kind: 'removed', object: unequip(target), target }
}

/**
 * `모두` 벗기 계획 — 오라클 `remove_all`(command3.c:573-583). 슬롯 순서로 OCURSE가 아닌 착용품 전부를 미착용 새
 * 문서로 돌려준다. 가시성 게이트가 없다(D9). 빈 배열이면 벗을 것이 없다(`nothing-worn`은 호출부가 사상한다).
 *
 * 순수 함수 — 입력을 변형하지 않는다.
 */
export function planRemoveAll(inventory: readonly ObjectInstance[]): readonly ObjectInstance[] {
  return wornInSlotOrder(inventory)
    .filter((doc) => !isCursed(doc.flags))
    .map(unequip)
}

// ── 무장 ────────────────────────────────────────────────────────────────────

/** 무장 명령 수준 거부 코드 — 지목 실패(command3.c:714-717). 이름·id 지목이 같은 문구라 코드도 하나다(D17). */
export const READY_COMMAND_REJECT_CODES = ['not-found'] as const
export type ReadyCommandRejectCode = (typeof READY_COMMAND_REJECT_CODES)[number]

/** 무장 거부 코드 전부 — 게이트 코드 ∪ 명령 수준 코드. 문구 표와 그 테스트가 이 배열을 본다. */
export const READY_REJECT_CODES = [
  ...READY_GATE_REJECT_CODES,
  ...READY_COMMAND_REJECT_CODES,
] as const
export type ReadyRejectCode = ReadyGateRejectCode | ReadyCommandRejectCode

/** `resolveReady` 입력 — 관찰자 flags는 호출부가 `composeCharacterFlags`로 합성해 넘긴다. */
export interface ReadyInput {
  /** 무장하는 사람의 전 소지품(착용·미착용 혼재). WIELD 칸 점유도 여기서 만든다. */
  readonly inventory: readonly ObjectInstance[]
  readonly selector: DropSelector
  /** 관찰자 P-flag hex — 이름 지목의 OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  readonly actor: WearActor
  /** 행위자 이름 — ONEWEV 귀속 소유 일치(`isBoundOwner`, command3.c:831)에 쓴다. */
  readonly actorName: string
}

type ReadyOccupiedOutcome = Extract<ReadyOutcome, { readonly code: OccupiedRejectCode }>
type ReadyOtherOutcome = Exclude<ReadyOutcome, ReadyOccupiedOutcome>

/**
 * 무장 판정 결과:
 * - 지목 실패 — `{kind:'rejected', code:'not-found'}`(대상 없음).
 * - 게이트 결과 — `readyGate` 결과에 지목한 원본 문서 `target`을 붙인다. 점유 거부는 WIELD 칸 무기 `occupant`도 싣는다.
 */
export type ReadyResolution =
  | { readonly kind: 'rejected'; readonly code: ReadyCommandRejectCode }
  | (ReadyOtherOutcome & { readonly target: ObjectInstance })
  | (ReadyOccupiedOutcome & { readonly target: ObjectInstance; readonly occupant: ObjectInstance })

/**
 * 미착용 소지품 하나의 무장을 판정한다 — 오라클 `ready`(command3.c:691-851) 중 판정부(710-835).
 *
 * 1. 지목 — `resolveUnwornTarget`(오라클 `find_obj`는 미착용 소지품만 본다. 이름은 OINVIS 게이트, id는 게이트 없음).
 * 2. 점유 슬롯 — `isSlotted` 착용품 지도(`wornBySlot`). 귀속 소유 일치는 `isBoundOwner(target, actorName)`.
 * 3. `readyGate` — 결과를 그대로 전달하고, 점유 거부에는 WIELD 칸 무기 문서를 붙인다(문구 `<점유물>`).
 *
 * 순수 함수 — 입력을 변형하지 않는다. `target`은 입력 `inventory`의 원소 참조 그대로다.
 */
export function resolveReady(input: ReadyInput): ReadyResolution {
  const target = resolveUnwornTarget(input.inventory, input.selector, input.observerFlags)
  if (target === undefined) return { kind: 'rejected', code: 'not-found' }

  const worn = wornBySlot(input.inventory)
  const outcome = readyGate({
    ...target,
    instance: target,
    occupiedSlots: new Set(worn.keys()),
    actor: input.actor,
    isBoundOwner: isBoundOwner(target, { name: input.actorName }),
  })
  return withTarget(outcome, target, worn)
}

// ── 쥐어 ────────────────────────────────────────────────────────────────────

/** 쥐기 명령 수준 거부 코드 — 지목 실패(command3.c:882-885). 이름·id 지목이 같은 문구라 코드도 하나다(D17). */
export const HOLD_COMMAND_REJECT_CODES = ['not-found'] as const
export type HoldCommandRejectCode = (typeof HOLD_COMMAND_REJECT_CODES)[number]

/** 쥐기 거부 코드 전부 — 게이트 코드 ∪ 명령 수준 코드. 문구 표와 그 테스트가 이 배열을 본다. */
export const HOLD_REJECT_CODES = [...HOLD_GATE_REJECT_CODES, ...HOLD_COMMAND_REJECT_CODES] as const
export type HoldRejectCode = HoldGateRejectCode | HoldCommandRejectCode

/** `resolveHold` 입력 — 착용 입력과 같은 모양이다(귀속 검사가 없어 행위자 이름이 필요 없다). */
export type HoldInput = WearInput

/**
 * 쥐기 판정 결과:
 * - 지목 실패 — `{kind:'rejected', code:'not-found'}`(대상 없음).
 * - 게이트 결과 — `holdGate` 결과에 지목한 원본 문서 `target`을 붙인다. `held-occupied`는 점유물을 문구에 쓰지 않아
 *   `slot`·`occupant`가 없다. 소각 멤버도 없다(holdGate 소각 코드 없음).
 */
export type HoldResolution =
  | { readonly kind: 'rejected'; readonly code: HoldCommandRejectCode }
  | (HoldOutcome & { readonly target: ObjectInstance })

/**
 * 미착용 소지품 하나의 쥐기를 판정한다 — 오라클 `hold`(command3.c:860-951) 중 판정부(880-937).
 *
 * 1. 지목 — `resolveUnwornTarget`(오라클 `find_obj`는 미착용 소지품만 본다. 이름은 OINVIS 게이트, id는 게이트 없음).
 * 2. 점유 슬롯 — `isSlotted` 착용품 지도(`wornBySlot`). WIELD 무기도 HELD 칸(slot 16)에 든다.
 * 3. `holdGate` — 결과를 그대로 전달하고 지목한 원본 문서를 붙인다.
 *
 * 순수 함수 — 입력을 변형하지 않는다. `target`은 입력 `inventory`의 원소 참조 그대로다.
 */
export function resolveHold(input: HoldInput): HoldResolution {
  const target = resolveUnwornTarget(input.inventory, input.selector, input.observerFlags)
  if (target === undefined) return { kind: 'rejected', code: 'not-found' }

  const worn = wornBySlot(input.inventory)
  const outcome = holdGate({
    ...target,
    instance: target,
    occupiedSlots: new Set(worn.keys()),
    actor: input.actor,
  })
  return withTarget(outcome, target, worn)
}
