import {
  spellByNo,
  type Character,
  type ClientCommand,
  type ObjectInstance,
  type OspellEntry,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { CARETAKER } from '../../combat/constants.js'
import type { CombatRng } from '../../combat/dice.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { DropSelector } from '../../items/drop.js'
import {
  resolveCarriedObject,
  resolveUnwornObjectById,
  resolveWornObjectById,
} from '../../items/carriedTargetResolver.js'
import { classifyItemSpell } from '../../items/itemSpell.js'
import type { BuffCastRule } from '../../magic/buffSpells.js'
import type { ItemDelivery } from '../../magic/castContext.js'
import { toCaster, type Caster } from '../../magic/caster.js'
import type { DebuffCastRule } from '../../magic/debuffSpells.js'
import { spellFail } from '../../magic/spellFail.js'
import type { SupportSpell } from '../../magic/supportSpells.js'
import { hasFlag } from '../../world/door.js'
import { F_ISSET, OCLSEL, OEVILO, OGOODO } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { RNOMAG } from '../../world/roomFlags.js'
import { resolveBuffTarget } from '../buffCastGates.js'
import {
  castTargetSelectorOf,
  resolveCastTarget,
  resolveSupportTarget,
  SPELL_CATALOG_MISSING_MESSAGE,
  SPELL_NOT_WIRED_MESSAGE,
  type CastTargetSelector,
} from '../castGates.js'
import { checkItemPreGates } from '../checkItemPreGates.js'
import { resolveDebuffTarget } from '../debuffCastGates.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { createPlayerTargetDeps } from '../playerTargetGates.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { checkSpellPlayerTarget } from '../spellPvpGate.js'
import { toInventoryItemView } from '../inventoryView.js'
import { makeErrorEvent } from '../serverEvent.js'
import { liveMissingError } from '../writeBackCaster.js'
import type { ResolvedBuffTarget, ResolvedSupportTarget } from './castEvents.js'
import type { ResolvedDebuffTarget } from './executeDebuffSpell.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { burnCarried, moveCarriedToFloor } from './carriedToFloor.js'
import type { OffensiveTarget } from './executeOffensiveSpell.js'

/**
 * 아이템 사용 명령(마셔·읽어·zap·사용, #205) 공용 조각 — 아이템 해석, 성향 튕김, OCLSEL 직업 제한, 8단계 직후
 * 판정(분류·대상 해석·아이템 사전 게이트, 읽어·zap은 `prepareItemCastFor`), 9~12단계 판정(`checkItemOwnerGates`·
 * `checkItemCastSideGates`), 소비 원시 조각(충전 감소·파괴). 언제 충전을 줄이고 언제 파괴할지(소비
 * 규칙)는 명령 모듈(마셔·읽어·zap)이 각자 정한다. 계열별 실행기 호출은 `itemUseExecute.ts`가 맡는다.
 *
 * ## 8단계 직후 판정(D4·D5·D12·D13·D13 확장)
 * `prepareItemSpell`은 원본에 없는 분류 단계(미이식 거부)와 대상 해석·아이템 사전 게이트를 첫 부수효과(9단계 성향
 * 튕김) 앞에서 한 번에 판정한다. 순수하다 — 은신 해제·마킹·전투 등록·rng를 부르지 않는다. 거부면 명령 핸들러가 원본
 * 문구로 끝내고 아이템을 소비하지 않는다. 사전 게이트의 시전자는 조립한 전투상태의 `toCaster`(마나·습득·직업)다.
 *
 * ## 라우터 모듈을 import하지 않는다
 * 반환 타입은 `itemHandlerCommon.ts`의 `HandlerResult`를 쓴다(구현 공통 규칙 — 순환 방지).
 */

/** 거부 결과 — 원본 문구와 오류 코드(카탈로그 누락만 internal). */
export interface ItemUseRejection {
  readonly ok: false
  readonly code: 'rule_rejected' | 'internal'
  readonly message: string
}

/**
 * 명령 단계 spell_fail 입력(읽어·zap 15단계) — 직업·레벨·지능 보너스. 8단계 직후 조립한 전투상태에서 뽑는다. 이후
 * 은신 해제(13단계)는 은신 상태만 바꾸고 이 세 값은 바꾸지 않으므로 실행 시점에 다시 조립하지 않는다.
 */
export type CommandSpellFailCaster = Pick<Caster, 'class' | 'level' | 'intBonus'>

/** 계열별 대상 해석 결과 — 계열마다 실행기 입력에 필요한 것만 싣는다. */
type PreparedFamilySpell =
  | {
      readonly kind: 'offensive'
      readonly spellNo: number
      readonly osp: OspellEntry
      readonly spellName: string
      readonly target: OffensiveTarget
    }
  | {
      readonly kind: 'support'
      readonly spell: SupportSpell
      readonly spellName: string
      readonly target: ResolvedSupportTarget
    }
  | {
      readonly kind: 'buff'
      readonly rule: BuffCastRule
      readonly spellName: string
      readonly target: ResolvedBuffTarget
      /** 타인 대상의 라이브 문서. 자기 대상은 실행 시점(은신 해제 뒤) 문서를 쓰므로 비운다. */
      readonly targetCharacter: Character | undefined
    }
  | {
      readonly kind: 'debuff'
      readonly rule: DebuffCastRule
      readonly spellName: string
      readonly target: ResolvedDebuffTarget
    }

/** 실행할 주문이 있는 계획 — 계열 해석 결과에 명령 단계 spell_fail 입력(`caster`)을 더한다. */
export type CastablePreparedItemSpell = PreparedFamilySpell & {
  readonly caster: CommandSpellFailCaster
}

/** 대상 해석까지 마친 실행 계획. `none`은 담긴 주문이 없다. */
export type PreparedItemSpell = { readonly kind: 'none' } | CastablePreparedItemSpell

export type ItemSpellPreparation =
  { readonly ok: true; readonly prepared: PreparedItemSpell } | ItemUseRejection

type FamilyResolution =
  { readonly ok: true; readonly prepared: PreparedFamilySpell } | ItemUseRejection

/** 8단계 직후 판정 입력 — 명령 핸들러가 명령당 1회 읽은 값이다. */
export interface ItemSpellScene {
  readonly casterId: string
  readonly live: LiveCharacter
  /** `live`에서 1회 합성한 P-flag(대상 리졸버의 관찰자 flags). */
  readonly flags: string
  readonly room: RoomNode
  readonly now: number
  /** 등록 전투상태(미등록이면 undefined) — 조립 carry. */
  readonly registered: PlayerCombatState | undefined
  readonly delivery: ItemDelivery
  /** 주문 대상 지목(물약은 언제나 `none`). */
  readonly selector: CastTargetSelector
}

/** 규칙 거부 이벤트 — `error{rule_rejected}`에 상관 키를 반향한다(명령 핸들러 공용). */
export function ruleRejected(message: string, correlationId: string | undefined): ServerEvent {
  return makeErrorEvent('rule_rejected', message, correlationId)
}

/** 주문 대상 필드(R8 접두) — 대상을 받는 아이템 사용 명령(item:read·item:zap·item:use)이 같은 이름으로 싣는다. */
type ItemCastTargetFields = Pick<
  Extract<ClientCommand, { type: 'item:read' }>,
  'castTarget' | 'castOrdinal' | 'instanceId' | 'characterId'
>

export type ItemCastSelection =
  | { readonly ok: true; readonly selector: CastTargetSelector }
  | { readonly ok: false; readonly error: ServerEvent }

/**
 * 주문 대상 지목을 selector로 접는다 — 접두 필드(castTarget·castOrdinal)를 progress:cast 이름(target·ordinal)으로
 * 옮겨 `castTargetSelectorOf`에 넘긴다. 스키마 refine이 "최대 하나"를 강제하므로 거부(`bad_payload`)는 도달하지
 * 않는 방어선이다.
 */
export function itemCastSelectorOf(
  command: ItemCastTargetFields,
  correlationId: string | undefined,
): ItemCastSelection {
  const selector = castTargetSelectorOf({
    target: command.castTarget,
    ordinal: command.castOrdinal,
    instanceId: command.instanceId,
    characterId: command.characterId,
  })
  if (selector === undefined) {
    return {
      ok: false,
      error: makeErrorEvent('bad_payload', '주문 대상 지목이 올바르지 않습니다', correlationId),
    }
  }
  return { ok: true, selector }
}

function reject(
  message: string,
  code: ItemUseRejection['code'] = 'rule_rejected',
): ItemUseRejection {
  return { ok: false, code, message }
}

/**
 * 아이템을 해석한다 — 소지품(`find_obj`) → 착용 슬롯(`ready` 스캔) 순서(magic1.c:515-529·388-400·697-709). id 지목은
 * 클라이언트 소지품 목록에서 온 본인 지목이라 가시성 게이트 없이 미착용 → 착용 순으로 찾는다.
 */
export function resolveUsedItem(
  inventory: readonly ObjectInstance[],
  selector: DropSelector,
  observerFlags: string,
): ObjectInstance | undefined {
  if (selector.kind === 'object') {
    const found =
      resolveUnwornObjectById(inventory, selector.objectId) ??
      resolveWornObjectById(inventory, selector.objectId)
    return found?.instance
  }
  return resolveCarriedObject(inventory, selector.query, observerFlags, selector.ordinal)?.instance
}

/**
 * 성향 튕김(9단계) — OGOODO 물건을 성향 -100 미만이, OEVILO 물건을 100 초과가 쓰면 튕긴다(magic1.c:616·421·725).
 * 착용 게이트(`alignmentAllowed`, ±50)와 기준이 달라 따로 둔다.
 */
export function isAlignmentBounced(flags: string, alignment: number): boolean {
  return (F_ISSET(flags, OGOODO) && alignment < -100) || (F_ISSET(flags, OEVILO) && alignment > 100)
}

/**
 * OCLSEL 직업 제한(10단계) — OCLSEL이 있고 (OCLSEL+직업) 비트가 없으며 직업이 CARETAKER 미만이면 막는다
 * (magic1.c:626·432·736). 착용 게이트(`oclselBlocks`, INVINCIBLE 기준)와 기준이 달라 따로 둔다.
 */
export function isClassForbidden(flags: string, characterClass: number): boolean {
  return (
    F_ISSET(flags, OCLSEL) && !F_ISSET(flags, OCLSEL + characterClass) && characterClass < CARETAKER
  )
}

/** 9·10단계 입력 — 쓴 아이템의 주인(라이브 엔트리)과 방. */
export interface ItemOwnerGateInput {
  readonly live: LiveCharacter
  readonly room: RoomNode
  readonly object: ObjectInstance
  readonly correlationId: string | undefined
}

/**
 * 9·10단계(마셔·읽어·zap 공용) — 성향 튕김(magic1.c:616·421·725, 부수효과 — 바닥 이동만 하고 대기 기록·은신
 * 해제·소비는 없다) → OCLSEL(:626·432·736, 문구는 명령마다 다르다). 통과면 undefined.
 */
export function checkItemOwnerGates(
  deps: ItemUseDeps,
  input: ItemOwnerGateInput,
  rules: { readonly action: ItemUseBounceAction; readonly classForbidden: string },
): HandlerResult | undefined {
  const { live, room, object, correlationId } = input
  if (isAlignmentBounced(object.flags, live.character.alignment)) {
    return bounceUsedItem(deps, live, room, object, rules.action)
  }
  if (isClassForbidden(object.flags, live.character.class)) {
    return ruleRejected(rules.classForbidden, correlationId)
  }
  return undefined
}

/** 9~12단계 입력 — 9·10단계 입력에 8단계 계획을 더한다. */
export interface ItemCastSideGateInput extends ItemOwnerGateInput {
  readonly prepared: PreparedItemSpell
}

/** 9~12단계 명령별 규칙 — 튕김 action, 원본 문구, 대기 판정(저장소가 명령마다 다르다). */
export interface ItemCastSideGateRules {
  readonly action: Extract<ItemUseBounceAction, 'read' | 'zap'>
  readonly messages: { readonly classForbidden: string; readonly nothingHappens: string }
  /** 대기 중이면 거부 문구(`pleaseWaitMessage`), 아니면 undefined. */
  readonly waitMessage: (characterId: string) => string | undefined
}

export type ItemCastSideGateResult =
  | { readonly ok: true; readonly prepared: CastablePreparedItemSpell }
  | { readonly ok: false; readonly result: HandlerResult }

/**
 * 9~12단계(읽어·zap 공용) — 9·10단계(`checkItemOwnerGates`) → 11 RNOMAG 또는 담긴 주문 없음(읽어 :438-441, zap
 * :743-746) → 12 대기(`rules.waitMessage`). 통과면 실행할 주문이 있는 계획으로 좁혀 돌려준다.
 */
export function checkItemCastSideGates(
  deps: ItemUseDeps,
  input: ItemCastSideGateInput,
  rules: ItemCastSideGateRules,
): ItemCastSideGateResult {
  const { live, room, prepared, correlationId } = input
  const owner = checkItemOwnerGates(deps, input, {
    action: rules.action,
    classForbidden: rules.messages.classForbidden,
  })
  if (owner !== undefined) return { ok: false, result: owner }
  if (hasFlag(room.flags, RNOMAG) || prepared.kind === 'none') {
    return { ok: false, result: ruleRejected(rules.messages.nothingHappens, correlationId) }
  }
  const wait = rules.waitMessage(live.character._id)
  if (wait !== undefined) return { ok: false, result: ruleRejected(wait, correlationId) }
  return { ok: true, prepared }
}

/**
 * 8단계 직후 판정 — 분류(`classifyItemSpell`, 미이식 거부) → 주문명 → 계열별 대상 해석(D13) → 아이템 사전
 * 게이트(`checkItemPreGates`, D13 확장). 순수 함수다. `magicpower < 1`이면 계획 `none`으로 통과한다 — 담긴 주문이
 * 없다는 거부는 명령별 단계(마셔 6, 읽어·zap 11)가 원본 문구로 한다.
 */
export function prepareItemSpell(
  deps: ItemUseDeps,
  scene: ItemSpellScene,
  magicpower: number,
): ItemSpellPreparation {
  const classified = classifyItemSpell(magicpower)
  if (classified.kind === 'none') return { ok: true, prepared: { kind: 'none' } }
  if (classified.kind === 'unported') return reject(SPELL_NOT_WIRED_MESSAGE)
  const spellName = spellByNo(classified.spellNo)?.koreanName
  if (spellName === undefined) return reject(SPELL_CATALOG_MISSING_MESSAGE, 'internal')

  // 조립은 대상 해석 앞이다 — 사람 대상 PvP 게이트의 매혹 거부가 시전자 `charmedUntil`(carry)을 읽는다.
  const carry = scene.registered === undefined ? undefined : toCarry(scene.registered)
  const state = assemblePlayerCombatState(scene.live, scene.flags, carry)
  const resolved = resolveTarget(deps, scene, state, classified, spellName)
  if (!resolved.ok) return resolved

  const caster = toCaster(state)
  const gate = checkItemPreGates(classified, scene.delivery, caster, scene.room)
  if (!gate.ok) return reject(gate.message)
  const spellFailCaster = { class: caster.class, level: caster.level, intBonus: caster.intBonus }
  return { ok: true, prepared: { ...resolved.prepared, caster: spellFailCaster } }
}

/** `prepareItemSpellFor` 입력 — 명령 핸들러가 명령당 1회 읽은 값과 담긴 주문 번호+1, 상관 키. */
export type ItemSpellRequest = Omit<ItemSpellScene, 'casterId' | 'registered'> & {
  readonly magicpower: number
  readonly correlationId: string | undefined
}

export type ItemSpellPreparationResult =
  | {
      readonly ok: true
      readonly prepared: PreparedItemSpell
      /** 판정에 쓴 장면 — 실행 입력(`ItemSpellExecution`)의 바탕이다. */
      readonly scene: ItemSpellScene
    }
  | { readonly ok: false; readonly error: ServerEvent }

/**
 * 8단계 직후 판정 래퍼 — 장면 조립(시전자 id·등록 전투상태) → `prepareItemSpell` → 거부면 원본 문구 오류 이벤트.
 * 부수효과가 없다(`prepareItemSpell`과 같다).
 */
export function prepareItemSpellFor(
  deps: ItemUseDeps,
  request: ItemSpellRequest,
): ItemSpellPreparationResult {
  const { magicpower, correlationId, ...rest } = request
  const casterId = rest.live.character._id
  const scene: ItemSpellScene = {
    ...rest,
    casterId,
    registered: deps.combatRegistry.get(casterId),
  }
  const preparation = prepareItemSpell(deps, scene, magicpower)
  if (!preparation.ok) {
    return {
      ok: false,
      error: makeErrorEvent(preparation.code, preparation.message, correlationId),
    }
  }
  return { ok: true, prepared: preparation.prepared, scene }
}

/** `prepareItemCastFor` 입력 — 주문 대상 지목을 받는 명령(읽어·zap)이 명령당 1회 읽은 값과 쓴 아이템. */
export interface ItemCastRequest {
  readonly live: LiveCharacter
  readonly flags: string
  readonly room: RoomNode
  readonly now: number
  readonly delivery: ItemDelivery
  readonly object: ObjectInstance
}

/**
 * 8단계와 그 직후(읽어·zap 공용) — 명령의 주문 대상 필드를 selector로 접고(`itemCastSelectorOf`) 담긴 주문으로
 * `prepareItemSpellFor`를 부른다. 부수효과가 없다. 물약은 대상이 없어 `prepareItemSpellFor`를 직접 부른다.
 */
export function prepareItemCastFor(
  deps: ItemUseDeps,
  command: ItemCastTargetFields & { readonly id?: string },
  request: ItemCastRequest,
): ItemSpellPreparationResult {
  const correlationId = command.id
  const castSelection = itemCastSelectorOf(command, correlationId)
  if (!castSelection.ok) return { ok: false, error: castSelection.error }
  const { object, ...rest } = request
  return prepareItemSpellFor(deps, {
    ...rest,
    selector: castSelection.selector,
    magicpower: object.magicpower,
    correlationId,
  })
}

/**
 * 명령 단계 spell_fail(읽어·zap 15단계, magic8.c spell_fail) — true면 실패다. 굴림표 밖 직업은 굴리지 않는다
 * (`spellFail` 주석의 known-divergence).
 */
export function rollCommandSpellFail(caster: CommandSpellFailCaster, rng: CombatRng): boolean {
  return spellFail(caster.class, caster.level, caster.intBonus, rng)
}

/**
 * 명령 단계 spell_fail 실패 결과 — 본인 `magic:cast{failed, spellName, delivery}`(원본 "당신의 주문이
 * 실패했습니다."). 효과·관찰 통지는 없다.
 */
export function failedItemCast(spellName: string, delivery: ItemDelivery): ServerEvent {
  return { type: 'magic:cast', outcome: 'failed', spellName, delivery }
}

type ClassifiedFamily = Exclude<ReturnType<typeof classifyItemSpell>, { kind: 'none' | 'unported' }>

/** 계열별 기존 리졸버로 대상을 해석한다(부작용 없음). 거부 문구는 각 리졸버의 원문이다. */
function resolveTarget(
  deps: ItemUseDeps,
  scene: ItemSpellScene,
  state: PlayerCombatState,
  family: ClassifiedFamily,
  spellName: string,
): FamilyResolution {
  switch (family.kind) {
    case 'offensive':
      return resolveOffensiveTarget(deps, scene, state, family, spellName)
    case 'support':
      return resolveSupportFamilyTarget(deps, scene, family, spellName)
    case 'buff':
      return resolveBuffFamilyTarget(deps, scene, family, spellName)
    case 'debuff':
      return resolveDebuffFamilyTarget(deps, scene, family, spellName)
  }
}

type FamilyOf<K extends ClassifiedFamily['kind']> = Extract<ClassifiedFamily, { readonly kind: K }>

/**
 * 공격 계열 대상 해석 — 다른 사람이면 대상 해석 직후·아이템 사전 게이트 앞에서 CAST와 같은 PvP 게이트
 * (`checkSpellPlayerTarget`, magic1.c:1048-1084)를 본다(pvp-spell-debuff-opening D7). 게이트는 읽기만 하므로 거부면
 * 대기 기록·은신 해제·성향 튕김·소비 없이 끝난다(원본 반환 0). 시전자 flags는 판정 장면 값(투명 해제 전)이다 —
 * PCHAOS·PFAMIL은 투명과 무관하다.
 */
function resolveOffensiveTarget(
  deps: ItemUseDeps,
  scene: ItemSpellScene,
  state: PlayerCombatState,
  family: FamilyOf<'offensive'>,
  spellName: string,
): FamilyResolution {
  const target = resolveCastTarget(deps, scene.room, scene.casterId, scene.flags, scene.selector)
  if (target.kind === 'rejected') return reject(target.message)
  if (target.kind === 'player') {
    const character = scene.live.character
    const verdict = checkSpellPlayerTarget(deps, {
      casterFlags: scene.flags,
      casterLevel: character.level,
      casterFamilyId: character.family?.id ?? 0,
      casterState: state,
      room: scene.room,
      victimId: target.characterId,
      now: scene.now,
    })
    if (!verdict.ok) return reject(verdict.message, verdict.code)
  }
  const { spellNo } = family
  return { ok: true, prepared: { kind: 'offensive', spellNo, osp: family.row, spellName, target } }
}

function resolveSupportFamilyTarget(
  deps: ItemUseDeps,
  scene: ItemSpellScene,
  family: FamilyOf<'support'>,
  spellName: string,
): FamilyResolution {
  const { room, casterId, flags, selector, delivery } = scene
  const target = resolveSupportTarget(
    createPlayerTargetDeps(deps),
    room,
    casterId,
    flags,
    scene.live.character.class,
    family.row,
    selector,
    delivery,
  )
  if (target.kind === 'rejected') return reject(target.message)
  return { ok: true, prepared: { kind: 'support', spell: family.row, spellName, target } }
}

/** 버프 — 타인 대상이면 그 라이브 문서를 싣는다(자기 대상은 실행 시점 문서를 쓰므로 비운다). */
function resolveBuffFamilyTarget(
  deps: ItemUseDeps,
  scene: ItemSpellScene,
  family: FamilyOf<'buff'>,
  spellName: string,
): FamilyResolution {
  const rule = family.row
  const { room, casterId, flags, selector } = scene
  const targetDeps = createPlayerTargetDeps(deps)
  const target = resolveBuffTarget(targetDeps, room, casterId, flags, rule, selector)
  if (target.kind === 'rejected') return reject(target.message)
  if (target.kind === 'self') {
    return {
      ok: true,
      prepared: { kind: 'buff', rule, spellName, target, targetCharacter: undefined },
    }
  }
  const targetCharacter = deps.liveRegistry.get(target.characterId)?.character
  if (targetCharacter === undefined) return reject(rule.messages.notFound)
  return { ok: true, prepared: { kind: 'buff', rule, spellName, target, targetCharacter } }
}

function resolveDebuffFamilyTarget(
  deps: ItemUseDeps,
  scene: ItemSpellScene,
  family: FamilyOf<'debuff'>,
  spellName: string,
): FamilyResolution {
  const { room, casterId, flags, selector } = scene
  const target = resolveDebuffTarget(deps, room, casterId, flags, family.row, selector)
  if (target.kind === 'rejected') return reject(target.message)
  return {
    ok: true,
    prepared: { kind: 'debuff', rule: family.row, spellName, target },
  }
}

/** 아이템 사용 성향 튕김 action — 프로토콜 `item:bounced` action에서 착용 계열(wear·wield·hold)을 뺀 것. */
export type ItemUseBounceAction = Exclude<
  Extract<ServerEvent, { type: 'item:bounced' }>['action'],
  'wear' | 'wield' | 'hold'
>

/**
 * 성향 튕김(9단계, 부수효과) — 아이템을 방 바닥으로 옮긴다(원본 `del_obj_crt` → `add_obj_rom`). 본인
 * `[inventory:removed, item:bounced{action}, world:room]`. 원본 방 문구가 없어 관찰자는 방 뷰만 받는다. 착용품이었으면
 * 착용 집합이 바뀌었으므로 바닥 이동이 등록한 엔트리로 전투상태를 다시 조립한다.
 */
function bounceUsedItem(
  deps: ItemUseDeps,
  current: LiveCharacter,
  room: RoomNode,
  object: ObjectInstance,
  action: ItemUseBounceAction,
): ServerEvent[] {
  const result: ServerEvent = { type: 'item:bounced', action, itemName: object.name }
  const { events, next } = moveCarriedToFloor(deps, current, room, object, undefined, result)
  if (object.equipped) refreshCombatState(deps, next, deps.now())
  return events
}

/**
 * 소비 대상 재조회 — 실행기가 라이브 엔트리를 교체했으므로 효과 반영 뒤 엔트리와 그 안의 아이템 문서를 다시 읽는다.
 * 없으면 undefined(호출처가 `error{internal}`로 끝낸다).
 */
function liveItemOf(
  deps: Pick<ItemUseDeps, 'liveRegistry'>,
  characterId: string,
  objectId: string,
): { readonly live: LiveCharacter; readonly object: ObjectInstance } | undefined {
  const live = deps.liveRegistry.get(characterId)
  const object = live?.inventory.find((doc) => doc._id === objectId)
  return live === undefined || object === undefined ? undefined : { live, object }
}

/**
 * 충전 1 소모(원시 조각) — `shotscur - 1`을 실은 새 문서로 소지품의 같은 자리를 바꾸고 `markObjectDirty` → 본인
 * `inventory:updated`. 언제 충전을 줄일지(소비 규칙)는 명령 모듈이 정한다. deps는 레지스트리·마킹만 받아 문 풀기
 * 실행기(`doorCommand.ts` `runUnlock`, 열쇠 1 소모)도 같은 조각을 쓴다.
 */
export function spendItemCharge(
  deps: Pick<ItemUseDeps, 'liveRegistry' | 'markObjectDirty'>,
  characterId: string,
  objectId: string,
  correlationId: string | undefined,
): readonly ServerEvent[] {
  const found = liveItemOf(deps, characterId, objectId)
  if (found === undefined) return [liveMissingError(correlationId)]
  const { live, object } = found
  const spent: ObjectInstance = { ...object, shotscur: object.shotscur - 1 }
  const inventory = live.inventory.map((doc) => (doc === object ? spent : doc))
  deps.liveRegistry.register({ ...live, inventory })
  deps.markObjectDirty(spent)
  return [{ type: 'inventory:updated', items: [toInventoryItemView(spent)] }]
}

/**
 * 파괴(원시 조각) — 소각 조각(`burnCarried`)으로 소지품에서 빼고 툼스톤 마킹 → 본인 `inventory:removed`. 착용품이었으면
 * 착용에서도 빠지므로 등록한 엔트리로 전투상태를 다시 조립한다(스펙 §3.4). 언제 파괴할지는 명령 모듈이 정한다.
 */
export function destroyUsedItem(
  deps: ItemUseDeps,
  characterId: string,
  objectId: string,
  correlationId: string | undefined,
): readonly ServerEvent[] {
  const found = liveItemOf(deps, characterId, objectId)
  if (found === undefined) return [liveMissingError(correlationId)]
  const { events, next } = burnCarried(deps, found.live, found.object)
  if (found.object.equipped) refreshCombatState(deps, next, deps.now())
  return [events]
}
