import {
  spellByNo,
  type Character,
  type CreatureInstance,
  type ObjectInstance,
  type OspellEntry,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { CARETAKER } from '../../combat/constants.js'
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
import { toCaster } from '../../magic/caster.js'
import type { DebuffCastRule } from '../../magic/debuffSpells.js'
import type { SupportSpell } from '../../magic/supportSpells.js'
import { F_ISSET, OCLSEL, OEVILO, OGOODO } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { resolveBuffTarget } from '../buffCastGates.js'
import {
  resolveCastTarget,
  resolveSupportTarget,
  SPELL_NOT_WIRED_MESSAGE,
  type CastTargetSelector,
} from '../castGates.js'
import { checkItemPreGates } from '../checkItemPreGates.js'
import { resolveDebuffTarget } from '../debuffCastGates.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { createPlayerTargetDeps } from '../playerTargetGates.js'
import { refreshCombatState } from '../refreshCombatState.js'
import { toInventoryItemView } from '../inventoryView.js'
import { liveMissingError } from '../writeBackCaster.js'
import type { ResolvedBuffTarget, ResolvedSupportTarget } from './castEvents.js'
import { burnCarried, moveCarriedToFloor } from './carriedToFloor.js'
import type { OffensiveTarget } from './executeOffensiveSpell.js'

/**
 * 아이템 사용 명령(마셔·읽어·zap·사용, #205) 공용 조각 — 아이템 해석, 성향 튕김, OCLSEL 직업 제한, 8단계 직후
 * 판정(분류·대상 해석·아이템 사전 게이트), 소비 원시 조각(충전 감소·파괴). 언제 충전을 줄이고 언제 파괴할지(소비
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

/** 대상 해석까지 마친 실행 계획 — 계열마다 실행기 입력에 필요한 것만 싣는다. `none`은 담긴 주문이 없다. */
export type PreparedItemSpell =
  | { readonly kind: 'none' }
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
      readonly creature: CreatureInstance
    }

export type ItemSpellPreparation =
  { readonly ok: true; readonly prepared: PreparedItemSpell } | ItemUseRejection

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
 * 성향 튕김(9단계) — OGOODO 물건을 성향 -100 미만이, OEVILO 물건을 100 초과가 쓰면 튕긴다(magic1.c:616·420·724).
 * 착용 게이트(`alignmentAllowed`, ±50)와 기준이 달라 따로 둔다. 현 성향 값 범위에서는 발동하지 않는다(그 JSDoc 참조).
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
  if (spellName === undefined) return reject('주문 카탈로그 항목을 찾을 수 없습니다', 'internal')

  const prepared = resolveTarget(deps, scene, classified, spellName)
  if (!prepared.ok) return prepared

  const carry = scene.registered === undefined ? undefined : toCarry(scene.registered)
  const caster = toCaster(assemblePlayerCombatState(scene.live, scene.flags, carry))
  const gate = checkItemPreGates(classified, scene.delivery, caster, scene.room)
  if (!gate.ok) return reject(gate.message)
  return prepared
}

type ClassifiedFamily = Exclude<ReturnType<typeof classifyItemSpell>, { kind: 'none' | 'unported' }>

/** 계열별 기존 리졸버로 대상을 해석한다(부작용 없음). 거부 문구는 각 리졸버의 원문이다. */
function resolveTarget(
  deps: ItemUseDeps,
  scene: ItemSpellScene,
  family: ClassifiedFamily,
  spellName: string,
): ItemSpellPreparation {
  const { room, casterId, flags, selector, delivery } = scene
  switch (family.kind) {
    case 'offensive': {
      const target = resolveCastTarget(deps, room, casterId, flags, selector)
      if (target.kind === 'rejected') return reject(target.message)
      const { spellNo } = family
      return {
        ok: true,
        prepared: { kind: 'offensive', spellNo, osp: family.row, spellName, target },
      }
    }
    case 'support': {
      const targetDeps = createPlayerTargetDeps(deps)
      const cls = scene.live.character.class
      const target = resolveSupportTarget(
        targetDeps,
        room,
        casterId,
        flags,
        cls,
        family.row,
        selector,
        delivery,
      )
      if (target.kind === 'rejected') return reject(target.message)
      return { ok: true, prepared: { kind: 'support', spell: family.row, spellName, target } }
    }
    case 'buff': {
      const rule = family.row
      const target = resolveBuffTarget(
        createPlayerTargetDeps(deps),
        room,
        casterId,
        flags,
        rule,
        selector,
      )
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
    case 'debuff': {
      const target = resolveDebuffTarget(deps, room, casterId, flags, family.row, selector)
      if (target.kind === 'rejected') return reject(target.message)
      return {
        ok: true,
        prepared: { kind: 'debuff', rule: family.row, spellName, creature: target.creature },
      }
    }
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
export function bounceUsedItem(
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
  deps: ItemUseDeps,
  characterId: string,
  objectId: string,
): { readonly live: LiveCharacter; readonly object: ObjectInstance } | undefined {
  const live = deps.liveRegistry.get(characterId)
  const object = live?.inventory.find((doc) => doc._id === objectId)
  return live === undefined || object === undefined ? undefined : { live, object }
}

/**
 * 충전 1 소모(원시 조각) — `shotscur - 1`을 실은 새 문서로 소지품의 같은 자리를 바꾸고 `markObjectDirty` → 본인
 * `inventory:updated`. 언제 충전을 줄일지(소비 규칙)는 명령 모듈이 정한다.
 */
export function spendItemCharge(
  deps: ItemUseDeps,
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
