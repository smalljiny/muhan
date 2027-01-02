/**
 * 방어구 착용(wear) 다층 게이트 — 오라클 command3.c wear()(라인 52~194)의 게이트 순서를
 * 글자 그대로 이식한 순수 함수. 실 소지품 이동·소각은 outcome만 반환하고, 그 반영은 착용 명령 핸들러
 * (`ws/handlers/wear.ts`·`wield.ts`·`hold.ts`, #201)가 맡는다.
 *
 * 게이트는 첫 실패에서 즉시 반환한다. questnum·ONEWEV(flags)를 반드시 스레드해야 소각·레벨
 * 게이트가 정확히 동작한다. 저주(OCURSE)는 게이트에 포함하지 않는다 — 저주는 탈착 시점 판정이다.
 */

import type { ObjectInstance } from 'shared'
import { F_ISSET, OALCRT } from '../world/hexFlags.js'
import {
  MAGE,
  CLERIC,
  FIGHTER,
  ASSASSIN,
  THIEF,
  PALADIN,
  RANGER,
  INVINCIBLE,
} from '../combat/constants.js'
import {
  SHARP,
  THRUST,
  ARMOR,
  BODY,
  NECK1,
  FINGER1,
  HEAD,
  WIELD,
  WIELD_SLOT,
  HELD,
  MAXWEAR,
  resolveSlot,
} from './taxonomy.js'
import {
  ONOMAG,
  ONEWEV,
  ONSHAT,
  OEVENT,
  ONOFEM,
  ONOMAL,
  MALE,
  isMarriageGated,
  alignmentAllowed,
  sizeAllowed,
  isPersonalBound,
  oclselBlocks,
} from './flags.js'

// ── 오라클 밸런스 상수(command3.c wear) ──────────────────────────────────────
/** 소각 임계 — shotsmax/shotscur가 이 값을 초과하면 손상 아이템으로 소각(command3.c:79 `> 1001`). */
const SHOTS_BURN_THRESHOLD = 1001
/** AC 소각 임계 — check_ac가 이 값을 초과하면 소각(command3.c:93 `> 151`). */
const AC_BURN_THRESHOLD = 151
/** AC 레벨 하한 — check_ac가 이 값 미만이면 0으로 리셋해 레벨 게이트를 면제(command3.c:98 `< 30`). */
const AC_LEVEL_FLOOR = 30
/** BODY 착용 시 AC 가중(command3.c:90 `armor *2`). */
const BODY_AC_WEIGHT = 2
/** 비BODY 착용 시 AC 가중(command3.c:91 `armor * 5`). */
const OTHER_AC_WEIGHT = 5

// ── 거부·소각·튕김 코드 ──────────────────────────────────────────────────────
// 게이트는 문구 대신 코드를 돌려준다. 원문(아이템 이름·점유물·조사)은 연결 계층의 명령별 문구 표가 만든다.
// 코드 유니온은 런타임 배열에서 만들어 문구 표·테스트가 같은 목록을 본다.

/** wearGate 거부 코드 — 오라클 command3.c wear 게이트 행 순서. */
export const WEAR_GATE_REJECT_CODES = [
  'not-wearable',
  'mage-armor',
  'male-only',
  'female-only',
  'level',
  'married-only',
  'neck-full',
  'finger-full',
  'occupied-head',
  'occupied',
  'broken',
  'class',
  'size',
] as const
/** readyGate 거부 코드 — 오라클 command3.c ready 게이트 행 순서. */
export const READY_GATE_REJECT_CODES = [
  'not-wieldable',
  'mage-weapon',
  'male-only',
  'female-only',
  'occupied',
  'class',
  'size',
  'level',
  'bound-other',
] as const
/** holdGate 거부 코드 — 오라클 command3.c hold 게이트 행 순서. */
export const HOLD_GATE_REJECT_CODES = ['not-holdable', 'held-occupied', 'class'] as const

export type WearGateRejectCode = (typeof WEAR_GATE_REJECT_CODES)[number]
export type ReadyGateRejectCode = (typeof READY_GATE_REJECT_CODES)[number]
export type HoldGateRejectCode = (typeof HOLD_GATE_REJECT_CODES)[number]

/** wearGate 소각 코드 — shots(③ 1001 초과)·ac(④ check_ac 151 초과). */
type WearBurnCode = 'shots' | 'ac'
/** readyGate 소각 코드 — dice(⑧)·shots(⑨)·shatter(⑩ ONSHAT+OALCRT). */
type ReadyBurnCode = 'dice' | 'shots' | 'shatter'
/** 튕김 코드 — 세 게이트 모두 성향(OGOODO·OEVILO) 하나뿐이다. */
type BounceCode = 'alignment'

/** 점유물 이름이 문구에 들어가는 거부 코드 — 점유 슬롯 인덱스를 함께 싣는다. */
export type OccupiedRejectCode = 'occupied' | 'occupied-head'

/**
 * 거부 결과 — 코드마다 분배한다. 점유 코드는 `slot`(점유 슬롯, 0-based)을 싣고 나머지는 코드만 싣는다.
 * 점유물 이름은 게이트 입력(`occupiedSlots`)에 없으므로 호출부가 `slot`으로 소지품에서 찾는다.
 */
type GateRejection<C extends string> = C extends OccupiedRejectCode
  ? { readonly kind: 'rejected'; readonly code: C; readonly slot: number }
  : { readonly kind: 'rejected'; readonly code: C }

/**
 * 게이트 결과 판별 유니온:
 * - equipped: 착용 성공, slot 설정된 새 인스턴스
 * - rejected: 게이트 거부(인벤에 그대로)
 * - burned: 밸런스 소각(파괴). 소각 코드가 없는 게이트(holdGate, B = never)는 이 멤버가 없다
 * - bounced: 성향 반발로 몸에서 튕김(reject와 별개)
 */
type GateOutcome<R extends string, B extends string> =
  | { readonly kind: 'equipped'; readonly object: ObjectInstance }
  | GateRejection<R>
  | ([B] extends [never] ? never : { readonly kind: 'burned'; readonly code: B })
  | { readonly kind: 'bounced'; readonly code: BounceCode }

export type WearOutcome = GateOutcome<WearGateRejectCode, WearBurnCode>
export type ReadyOutcome = GateOutcome<ReadyGateRejectCode, ReadyBurnCode>
export type HoldOutcome = GateOutcome<HoldGateRejectCode, never>

/** 단일 착용 AC 소각 술어 — 오라클 `check_ac > 151`(command3.c:93). `모두` 착용의 `> 150`과 다르다. */
export function isWearAcBurn(checkAc: number): boolean {
  return checkAc > AC_BURN_THRESHOLD
}

/**
 * 성별 게이트 — 오라클은 ONOFEM(+PMALES 아님)과 ONOMAL(+PMALES)을 따로 검사해 문구를 가른다
 * (command3.c:67-77·732-742). PMALES 판정은 `gender === MALE`이라 성별 미설정은 남성이 아니다.
 * 통과하면 null.
 */
export function genderRejectCode(
  flags: string,
  gender: number,
): 'male-only' | 'female-only' | null {
  const isMale = gender === MALE
  if (F_ISSET(flags, ONOFEM) && !isMale) return 'male-only'
  if (F_ISSET(flags, ONOMAL) && isMale) return 'female-only'
  return null
}

/**
 * 착용(`입어`) 가능 wearflag — `1..MAXWEAR` 안이면서 HELD·WIELD가 아니다. 범위 밖 값은 `ready[]` 밖을
 * 가리키는 손상 데이터라 슬롯을 만들지 않는다(command3.c:55-59 자리).
 */
export function isWearableFlag(wearflag: number): boolean {
  return wearflag >= 1 && wearflag <= MAXWEAR && wearflag !== WIELD && wearflag !== HELD
}

/** 도술사·불제자(MAGE·CLERIC) — 방어구 ONOMAG·무거운 무기 제한이 함께 쓰는 직업 판정. */
export function isMageOrCleric(cls: number): boolean {
  return cls === MAGE || cls === CLERIC
}

/** 착용 check_ac — BODY는 armor×2, 그 밖은 armor×5(command3.c:90-91). */
export function wearCheckAc(wearflag: number, armor: number): number {
  return armor * (wearflag === BODY ? BODY_AC_WEIGHT : OTHER_AC_WEIGHT)
}

/** shots 1001 초과 — shotsmax·shotscur 어느 한쪽이라도 넘으면 참(command3.c:79). questnum 판정은 호출부가 한다. */
export function isShotsOverLimit(shotsmax: number, shotscur: number): boolean {
  return shotsmax > SHOTS_BURN_THRESHOLD || shotscur > SHOTS_BURN_THRESHOLD
}

/** 착용 레벨 게이트 입력 — 아이템 쪽 재료. */
export interface WearLevelItem {
  readonly flags: string
  readonly questnum: number
  readonly checkAc: number
}

/**
 * 착용 레벨 거부 — check_ac가 30 미만이면 0으로 리셋한 뒤, class<INVINCIBLE·questnum 0·ONEWEV 아님·
 * level<check_ac이면 참(command3.c:98-100). 소각 판정은 리셋 이전 값으로 호출부가 먼저 한다.
 */
export function isWearLevelBlocked(actor: WearActor, item: WearLevelItem): boolean {
  const checkAc = item.checkAc < AC_LEVEL_FLOOR ? 0 : item.checkAc
  return (
    actor.class < INVINCIBLE &&
    item.questnum === 0 &&
    !F_ISSET(item.flags, ONEWEV) &&
    actor.level < checkAc
  )
}

/**
 * 슬롯 만석 거부 — 오라클 111-136의 네 갈래. NECK1·FINGER1은 그룹 만석, 그 밖은 `wearflag − 1` 한 칸 점유다.
 * HEAD는 문구가 달라(머리에 쓰고) 따로 가른다.
 */
function slotFullRejection(wearflag: number): GateRejection<WearGateRejectCode> {
  if (wearflag === NECK1) return { kind: 'rejected', code: 'neck-full' }
  if (wearflag === FINGER1) return { kind: 'rejected', code: 'finger-full' }
  const slot = wearflag - 1
  if (wearflag === HEAD) return { kind: 'rejected', code: 'occupied-head', slot }
  return { kind: 'rejected', code: 'occupied', slot }
}

/**
 * 착용 주체 — E6 보류 필드(married·수치 alignment)를 명시 입력으로 받는다.
 * gender는 1=남/2=여. race는 mtype.h RACE 인코딩.
 */
export interface WearActor {
  readonly class: number
  readonly level: number
  readonly gender: number
  readonly alignment: number
  readonly race: number
  readonly married: boolean
}

/**
 * wearGate 입력 — object의 instance + template 스탯 + 점유 슬롯 + 착용 주체.
 * questnum·flags(ONEWEV 포함)를 스레드해야 소각·레벨 게이트가 정확히 동작한다.
 */
export interface WearParams {
  readonly flags: string
  readonly type: number
  readonly wearflag: number
  readonly armor: number
  readonly shotsmax: number
  readonly shotscur: number
  readonly questnum: number
  readonly instance: ObjectInstance
  readonly occupiedSlots: ReadonlySet<number>
  readonly actor: WearActor
}

/** 게이트 단계 결과 — null이면 다음 단계로 진행한다. */
type Pending<O> = Exclude<O, { kind: 'equipped' }> | null

/**
 * wearGate ①~⑤ — 슬롯 판정 앞의 직업·성별·소각·레벨·결혼 게이트(command3.c:61-109).
 * 라우팅(⓪)은 호출부가 먼저 거른다.
 */
function wearPreSlotGates(params: WearParams): Pending<WearOutcome> {
  const { flags, type, wearflag, armor, shotsmax, shotscur, questnum, actor } = params
  const isArmor = type === ARMOR

  // ① ONOMAG — type===ARMOR 조건부, MAGE/CLERIC 착용 금지(command3.c:61).
  // flags.ts의 융합 classAllowed(ONOMAG+OCLSEL)를 쓰지 않는다 — 오라클은 ONOMAG를 ①,
  // OCLSEL을 ⑨로 분리 검사하므로 융합 predicate를 쓰면 게이트 순서가 깨진다(⑨ 참조).
  if (isArmor && F_ISSET(flags, ONOMAG) && isMageOrCleric(actor.class)) {
    return { kind: 'rejected', code: 'mage-armor' }
  }

  // ② 성별 — type===ARMOR 조건부, ONOFEM+비남성·ONOMAL+남성을 따로 거부(command3.c:67-77).
  const genderCode = isArmor ? genderRejectCode(flags, actor.gender) : null
  if (genderCode !== null) return { kind: 'rejected', code: genderCode }

  // ③ 소각-shots — shotsmax/shotscur가 1001 초과면 questnum===0일 때 소각, 아니면 우회(command3.c:79).
  if (isShotsOverLimit(shotsmax, shotscur) && questnum === 0) {
    return { kind: 'burned', code: 'shots' }
  }

  // ④ 레벨/AC — intra-순서 엄격(command3.c:90-100).
  const checkAc = wearCheckAc(wearflag, armor)
  // 소각은 <30 리셋 이전에 검사 — ONEWEV은 이 소각을 면제하지 않는다(questnum만).
  if (isWearAcBurn(checkAc) && questnum === 0) return { kind: 'burned', code: 'ac' }
  // 리셋·ONEWEV 면제는 isWearLevelBlocked가 처리한다 — 소각 검사 이후라 >151 아이템을 구제하지 못한다.
  if (isWearLevelBlocked(actor, { flags, questnum, checkAc })) {
    return { kind: 'rejected', code: 'level' }
  }

  // ⑤ 결혼 — type===ARMOR 조건부, OMARRI+미혼 거부(command3.c:105).
  if (isArmor && isMarriageGated(flags) && !actor.married) {
    return { kind: 'rejected', code: 'married-only' }
  }
  return null
}

/** wearGate ⑦~⑩ — 슬롯 판정 뒤의 파손·성향·직업·크기 게이트(command3.c:138-191). */
function wearPostSlotGates(params: WearParams): Pending<WearOutcome> {
  const { flags, shotscur, actor } = params

  // ⑦ 파손 — shotscur<1이면 부서져서 착용 불가(command3.c:138).
  if (shotscur < 1) return { kind: 'rejected', code: 'broken' }

  // ⑧ 성향 — OGOODO+성향<-50·OEVILO+성향>50이면 몸에서 튕김(command3.c:143·152).
  if (!alignmentAllowed(flags, actor.alignment)) return { kind: 'bounced', code: 'alignment' }

  // ⑨ OCLSEL — class<INVINCIBLE 게이트. ONOMAG은 ①에서 이미 처리하므로 OCLSEL만 개별 검사(command3.c:162).
  if (oclselBlocks(flags, actor.class)) return { kind: 'rejected', code: 'class' }

  // ⑩ OSIZE — class<INVINCIBLE 게이트. sizeAllowed는 INVINCIBLE 우회를 담지 않으므로 외부에서 감싼다(command3.c:168-191).
  if (!sizeAllowed(flags, actor.race) && actor.class < INVINCIBLE) {
    return { kind: 'rejected', code: 'size' }
  }
  return null
}

/**
 * 방어구 착용 다층 게이트 — 오라클 순서대로 첫 실패에서 즉시 반환한다.
 * 통과 시 ⑥에서 얻은 slot으로 equipped 새 인스턴스를 반환한다(입력 불변).
 */
export function wearGate(params: WearParams): WearOutcome {
  const { wearflag, instance, occupiedSlots } = params

  // ⓪ 라우팅 — wear는 방어구/장신구 전용. 무기(WIELD)·든 아이템(HELD)·미착용(0)과
  // 착용 슬롯 범위(1..MAXWEAR) 밖 wearflag는 슬롯을 만들지 않고 거부한다(command3.c:55-59).
  if (!isWearableFlag(wearflag)) return { kind: 'rejected', code: 'not-wearable' }

  const preSlot = wearPreSlotGates(params)
  if (preSlot !== null) return preSlot

  // ⑥ 슬롯 점유 — resolveSlot 1회만 호출. null이면 만석 거부(목·손가락·머리·그 밖), non-null이면 통과 시 재사용.
  const slot = resolveSlot(wearflag, occupiedSlots)
  if (slot === null) return slotFullRejection(wearflag)

  const postSlot = wearPostSlotGates(params)
  if (postSlot !== null) return postSlot

  // 통과 — ⑥에서 얻은 slot으로 equipped 새 인스턴스(입력 불변).
  return { kind: 'equipped', object: { ...instance, equipped: true, slot } }
}

// ── 무기 장착(ready)·쥠(hold) 게이트 상수(command3.c ready/hold) ─────────────
// WIELD 슬롯은 WIELD−1(=19), HELD 슬롯은 HELD−1(=16)이며 단일 슬롯이므로 resolveSlot 결과를 그대로 재사용한다
// (오라클 `ready[WIELD-1]`·`ready[HELD-1]`).

/** 마법사 무거운무기 dice합 임계 — 초과 시 MAGE/CLERIC 거부(command3.c:724 `> 14`). */
const MAGE_WEAPON_DICE_LIMIT = 14
/** 무기 dice합 소각 임계 — 초과 시(questnum===0 && !ONEWEV) 소각(command3.c:786 `>39`). */
const WEAPON_BURN_DICE_LIMIT = 39
/** 무기 shots 소각 임계 — shotsmax/shotscur가 초과 시(!ONEWEV) 소각(command3.c:793 `> 600`). */
const WEAPON_SHOTS_LIMIT = 600
/** 레벨 게이트 check_dmg 임계 — 초과 시 레벨 검사(command3.c:815 `check_dmg > 15`). */
const LEVEL_CHECK_DMG_THRESHOLD = 15
/** 레벨 요구 배수 — level < check_dmg*3이면 거부(command3.c:816 `check_dmg * 3`). */
const LEVEL_DMG_MULTIPLIER = 3
/** FIGHTER check_dmg 완화(command3.c:809 `check_dmg -= 7`). */
const FIGHTER_DMG_RELIEF = 7
/** ASSASSIN/THIEF check_dmg 완화(command3.c:810-811 `check_dmg -= 3`). */
const ASSASSIN_THIEF_DMG_RELIEF = 3
/** PALADIN/RANGER check_dmg 완화(command3.c:812-813 `check_dmg -= 2`). */
const PALADIN_RANGER_DMG_RELIEF = 2
/** hold 강력무기 dice합 임계 — 초과 시 거부(command3.c:904 `> 100`). */
const HELD_DICE_LIMIT = 100

/**
 * readyGate 입력 — object의 instance + template 무기 스탯 + 점유 슬롯 + 착용 주체 + 소유자 일치 여부.
 * isBoundOwner는 오라클 `strcmp(obj->key[2], ply->name)==0`(command3.c:831)의 명시 입력이다 — `resolveReady`가 `wearActor.ts`의 `isBoundOwner`로 판정해 넘긴다(#201).
 */
export interface ReadyParams {
  readonly flags: string
  readonly type: number
  readonly wearflag: number
  readonly ndice: number
  readonly sdice: number
  readonly pdice: number
  readonly shotsmax: number
  readonly shotscur: number
  readonly questnum: number
  readonly instance: ObjectInstance
  readonly occupiedSlots: ReadonlySet<number>
  readonly actor: WearActor
  readonly isBoundOwner: boolean
}

/**
 * holdGate 입력 — object의 instance + template 스탯 + 점유 슬롯 + 착용 주체(class·alignment 사용).
 */
export interface HoldParams {
  readonly flags: string
  readonly type: number
  readonly wearflag: number
  readonly ndice: number
  readonly sdice: number
  readonly pdice: number
  readonly questnum: number
  readonly instance: ObjectInstance
  readonly occupiedSlots: ReadonlySet<number>
  readonly actor: WearActor
}

/** readyGate ⑧~⑫ — 소각 세 갈래·레벨·귀속 게이트(command3.c:786-834). */
function readyBurnAndLevelGates(params: ReadyParams, dmg: number): Pending<ReadyOutcome> {
  const { flags, shotsmax, shotscur, questnum, actor, isBoundOwner } = params
  const isNewEvent = F_ISSET(flags, ONEWEV)

  // ⑧ dice-소각 — dice합>39 + questnum===0 + !ONEWEV이면 소각(command3.c:786-792).
  if (dmg > WEAPON_BURN_DICE_LIMIT && questnum === 0 && !isNewEvent)
    return { kind: 'burned', code: 'dice' }

  // ⑨ shots-소각 — !ONEWEV + (shotsmax>600 || shotscur>600)이면 소각. questnum 무관(⑧과 비대칭, command3.c:793-798).
  if (!isNewEvent && (shotsmax > WEAPON_SHOTS_LIMIT || shotscur > WEAPON_SHOTS_LIMIT)) {
    return { kind: 'burned', code: 'shots' }
  }

  // ⑩ shatter-crit 소각 — ONSHAT+OALCRT 동시면 소각(command3.c:799-803).
  if (F_ISSET(flags, ONSHAT) && F_ISSET(flags, OALCRT)) return { kind: 'burned', code: 'shatter' }

  // ⑪ 레벨 — check_dmg 직업별 감산 후 판정(command3.c:804-818).
  let checkDmg = dmg
  if (actor.class === FIGHTER) checkDmg -= FIGHTER_DMG_RELIEF
  if (actor.class === ASSASSIN || actor.class === THIEF) checkDmg -= ASSASSIN_THIEF_DMG_RELIEF
  if (actor.class === PALADIN || actor.class === RANGER) checkDmg -= PALADIN_RANGER_DMG_RELIEF
  if (
    actor.class < INVINCIBLE &&
    checkDmg > LEVEL_CHECK_DMG_THRESHOLD &&
    !isNewEvent &&
    actor.level < checkDmg * LEVEL_DMG_MULTIPLIER &&
    questnum === 0
  ) {
    return { kind: 'rejected', code: 'level' }
  }

  // ⑫ ONEWEV 귀속 — 귀속템이며 소유자가 아니면 거부(command3.c:831-834).
  if (isPersonalBound(flags) && !isBoundOwner) return { kind: 'rejected', code: 'bound-other' }
  return null
}

/**
 * 무기 장착(ready) 다층 게이트 — 오라클 command3.c ready()(라인 710~835)의 순서를 글자 그대로 이식한다.
 * 게이트는 첫 실패에서 즉시 반환한다. 실 인벤 이동·객체 파괴는 outcome만 반환한다.
 */
export function readyGate(params: ReadyParams): ReadyOutcome {
  const { flags, type, wearflag, ndice, sdice, pdice, questnum, instance, occupiedSlots, actor } =
    params
  const dmg = ndice * sdice + pdice
  const isWeaponEdge = type === SHARP || type === THRUST

  // ① WIELD 아님 — 무장 대상이 아니면 거부(command3.c:719).
  if (wearflag !== WIELD) return { kind: 'rejected', code: 'not-wieldable' }

  // ② 마법사 무거운무기 제한 — dice-threshold(ONOMAG 아님!). SHARP/THRUST + dice합>14 + MAGE/CLERIC 거부.
  // 플래그 없는 dice 규칙이다(command3.c:724-730). questnum!==0·ONEWEV이면 우회.
  if (
    isWeaponEdge &&
    questnum === 0 &&
    !F_ISSET(flags, ONEWEV) &&
    dmg > MAGE_WEAPON_DICE_LIMIT &&
    isMageOrCleric(actor.class)
  ) {
    return { kind: 'rejected', code: 'mage-weapon' }
  }

  // ③ 성별 — SHARP/THRUST 조건부. ONOFEM+비남성·ONOMAL+남성을 따로 거부(command3.c:732-742).
  const genderCode = isWeaponEdge ? genderRejectCode(flags, actor.gender) : null
  if (genderCode !== null) return { kind: 'rejected', code: genderCode }

  // ④ WIELD 슬롯 점유 — resolveSlot 1회 호출. null(슬롯19 점유)이면 거부, non-null이면 통과 시 재사용(command3.c:744).
  const slot = resolveSlot(WIELD, occupiedSlots)
  if (slot === null) return { kind: 'rejected', code: 'occupied', slot: WIELD_SLOT }

  // ⑤ OCLSEL — class<INVINCIBLE 게이트(command3.c:750-754).
  if (oclselBlocks(flags, actor.class)) return { kind: 'rejected', code: 'class' }

  // ⑥ 성향 — OGOODO+성향<-50·OEVILO+성향>50이면 몸에서 튕겨 바닥 낙하(command3.c:756-773).
  if (!alignmentAllowed(flags, actor.alignment)) return { kind: 'bounced', code: 'alignment' }

  // ⑦ OSIZE — class<INVINCIBLE 게이트(command3.c:775-798).
  if (!sizeAllowed(flags, actor.race) && actor.class < INVINCIBLE)
    return { kind: 'rejected', code: 'size' }

  const later = readyBurnAndLevelGates(params, dmg)
  if (later !== null) return later

  // 통과 — ④에서 얻은 slot(=WIELD_SLOT)으로 equipped 새 인스턴스(입력 불변).
  return { kind: 'equipped', object: { ...instance, equipped: true, slot } }
}

/** 쥐기에서 누구에게나 거부되는지 보는 데 쓰는 아이템 필드. */
type HoldBarItem = Pick<HoldParams, 'flags' | 'questnum' | 'ndice' | 'sdice' | 'pdice'>

/** 이벤트(OEVENT)·임무(questnum>0)·귀속(ONEWEV) 물건 — `holdGate` ②③(command3.c:891-898). */
function isHoldBarredByFlagOrQuest(item: Pick<HoldBarItem, 'flags' | 'questnum'>): boolean {
  return F_ISSET(item.flags, OEVENT) || F_ISSET(item.flags, ONEWEV) || item.questnum > 0
}

/** 주사위 합이 100을 넘는 물건 — `holdGate` ⑤(command3.c:904). */
function isHoldBarredByDice(item: Pick<HoldBarItem, 'ndice' | 'sdice' | 'pdice'>): boolean {
  return item.ndice * item.sdice + item.pdice > HELD_DICE_LIMIT
}

/**
 * 누가 쥐어도 거부되는 물건 — 소지품 항목의 착용 동사(`ws/inventoryView.ts`)가 쥐어를 싣지 않을 물건을 가린다.
 * `holdGate`는 두 술어 사이에서 쥔 칸을 보므로 이 함수를 쓰지 않고 술어를 저마다의 자리에서 부른다. 한 번에 보면
 * 쥔 칸이 찼을 때의 거부 코드가 바뀐다. wearflag(①)와 사람에 따라 다른 거부(⑥⑦)는 보지 않는다.
 */
export function isNeverHoldable(item: HoldBarItem): boolean {
  return isHoldBarredByFlagOrQuest(item) || isHoldBarredByDice(item)
}

/**
 * 쥠(hold) 다층 게이트 — 오라클 command3.c hold()(라인 860~950)의 순서를 글자 그대로 이식한다.
 * 게이트는 첫 실패에서 즉시 반환한다. 통과 시 type과 무관하게 equipped+HELD 슬롯을 무조건 설정한다
 * (오라클 `ready[HELD-1]=obj`는 무조건이며, `type<ARMOR` 조건은 포트가 drop한 OWHELD 플래그 전용이다).
 */
export function holdGate(params: HoldParams): HoldOutcome {
  const { flags, wearflag, instance, occupiedSlots, actor } = params

  // ① HELD/WIELD 아님 — 쥘 수 있는 대상이 아니면 거부(command3.c:887).
  if (wearflag !== HELD && wearflag !== WIELD) {
    return { kind: 'rejected', code: 'not-holdable' }
  }

  // ② 이벤트템/임무템 — OEVENT || questnum>0이면 거부(command3.c:891-894).
  // ③ 귀속템/임무템 — ONEWEV || questnum>0이면 거부(command3.c:895-898). ②와 붙어 있고 코드가 같아 함께 본다.
  if (isHoldBarredByFlagOrQuest(params)) {
    return { kind: 'rejected', code: 'not-holdable' }
  }

  // ④ HELD 슬롯 점유 — resolveSlot 1회 호출. null(슬롯16 점유)이면 거부, non-null이면 통과 시 재사용(command3.c:900).
  const slot = resolveSlot(HELD, occupiedSlots)
  if (slot === null) {
    return { kind: 'rejected', code: 'held-occupied' }
  }

  // ⑤ 강력무기 — dice합>100이면 거부(command3.c:904).
  if (isHoldBarredByDice(params)) {
    return { kind: 'rejected', code: 'not-holdable' }
  }

  // ⑥ OCLSEL — class<INVINCIBLE 게이트(command3.c:913-917). 플랜 T6.2 요약 초과, 오라클 충실.
  if (oclselBlocks(flags, actor.class)) {
    return { kind: 'rejected', code: 'class' }
  }

  // ⑦ 성향 — OGOODO+성향<-50·OEVILO+성향>50이면 손에서 튕겨 바닥 낙하(command3.c:919-937).
  // 플랜 T6.2 요약 초과, 오라클 충실.
  if (!alignmentAllowed(flags, actor.alignment)) {
    return { kind: 'bounced', code: 'alignment' }
  }

  // 통과 — ④에서 얻은 slot(=HELD−1=16)으로 equipped 새 인스턴스(입력 불변). type과 무관하게 무조건 설정.
  return { kind: 'equipped', object: { ...instance, equipped: true, slot } }
}
