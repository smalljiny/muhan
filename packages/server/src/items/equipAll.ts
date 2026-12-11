import type { ObjectInstance } from 'shared'
import { wornBySlot } from './carriedTargetResolver.js'
import { alignmentAllowed, isMarriageGated, ONOMAG, oclselBlocks, sizeAllowed } from './flags.js'
import { ARMOR, resolveSlot } from './taxonomy.js'
import { F_ISSET, OINVIS, PDINVI } from '../world/hexFlags.js'
import {
  genderRejectCode,
  isMageOrCleric,
  isShotsOverLimit,
  isWearLevelBlocked,
  isWearableFlag,
  wearCheckAc,
  type WearActor,
} from './wear.js'

/**
 * `모두` 착용 계획 순수 판정 — 오라클 `wear_all`(command3.c:287-477). 단일 착용 게이트(`wearGate`)를 재사용하지 않고
 * 건너뛰기 규칙을 술어 배열로 둔다(D19). `equip.ts`가 다시 내보내므로 호출부는 `equip.js`에서 가져온다.
 */

/** `모두` 착용 AC 건너뜀 임계 — 단일 착용 소각 임계(151)와 다르다(command3.c:345 `> 150`). */
const WEAR_ALL_AC_SKIP_THRESHOLD = 150

/** `모두` 착용 AC 건너뜀 술어 — 오라클 `check_ac > 150`(command3.c:345). 단일 착용의 `isWearAcBurn`(`> 151`)과 다르다. */
export function isWearAllAcSkip(checkAc: number): boolean {
  return checkAc > WEAR_ALL_AC_SKIP_THRESHOLD
}

/** `planWearAll` 입력 — 관찰자 flags는 호출부가 `composeCharacterFlags`로 합성해 넘긴다. */
export interface WearAllInput {
  /** 입는 사람의 전 소지품(착용·미착용 혼재). 미착용만 후보이고 착용품은 점유 슬롯을 만든다. */
  readonly inventory: readonly ObjectInstance[]
  /** 관찰자 P-flag hex — OINVIS 후보 건너뜀(PDINVI 예외)에 쓴다. */
  readonly observerFlags: string
  readonly actor: WearActor
}

/** 건너뛰기 규칙 하나의 판단 재료 — 후보·액터·관찰자 flags·지금까지 누적한 점유 슬롯. */
interface WearAllCandidate {
  readonly item: ObjectInstance
  readonly actor: WearActor
  readonly observerFlags: string
  readonly occupied: ReadonlySet<number>
}

/** 건너뛰기 규칙 — true면 그 후보를 안내 없이 건너뛴다. */
type WearAllSkipRule = (candidate: WearAllCandidate) => boolean

/** 착용 슬롯 범위 밖이거나 0·HELD·WIELD — 슬롯을 만들지 않는다(command3.c:305-307, "유효 슬롯 범위"). */
function skipsUnwearableFlag({ item }: WearAllCandidate): boolean {
  return !isWearableFlag(item.wearflag)
}

/** PDINVI 없는 관찰자에게 OINVIS(command3.c:305-306). */
function skipsInvisible({ item, observerFlags }: WearAllCandidate): boolean {
  return !F_ISSET(observerFlags, PDINVI) && F_ISSET(item.flags, OINVIS)
}

/** ARMOR+ONOMAG+(MAGE|CLERIC)(command3.c:311-315). */
function skipsMageArmor({ item, actor }: WearAllCandidate): boolean {
  return item.type === ARMOR && F_ISSET(item.flags, ONOMAG) && isMageOrCleric(actor.class)
}

/** ARMOR+ONOFEM+비남성·ONOMAL+남성(command3.c:317-327). PMALES는 `gender === MALE`이라 미설정도 비남성이다. */
function skipsGender({ item, actor }: WearAllCandidate): boolean {
  return item.type === ARMOR && genderRejectCode(item.flags, actor.gender) !== null
}

/** ARMOR+OMARRI+미혼(command3.c:329-333). */
function skipsMarriedOnly({ item, actor }: WearAllCandidate): boolean {
  return item.type === ARMOR && isMarriageGated(item.flags) && !actor.married
}

/** shots 1001 초과 + questnum 0 — 단일 착용과 달리 태우지 않고 건너뛴다(command3.c:335-340). */
function skipsOverShots({ item }: WearAllCandidate): boolean {
  return isShotsOverLimit(item.shotsmax, item.shotscur) && item.questnum === 0
}

/** check_ac 150 초과 + questnum 0 — 단일 착용과 달리 태우지 않고 건너뛴다(command3.c:345-348). */
function skipsOverAc({ item }: WearAllCandidate): boolean {
  return isWearAllAcSkip(wearCheckAc(item.wearflag, item.armor)) && item.questnum === 0
}

/** 레벨 게이트 — check_ac 30 미만은 0, ONEWEV·questnum·INVINCIBLE 이상은 면제(command3.c:349-354). */
function skipsLevel({ item, actor }: WearAllCandidate): boolean {
  const checkAc = wearCheckAc(item.wearflag, item.armor)
  return isWearLevelBlocked(actor, { flags: item.flags, questnum: item.questnum, checkAc })
}

/** 부서진 물건 — shotscur 1 미만(command3.c:383-386). */
function skipsBroken({ item }: WearAllCandidate): boolean {
  return item.shotscur < 1
}

/** OCLSEL 직업 비트 없음(class<INVINCIBLE, command3.c:389-393). */
function skipsClass({ item, actor }: WearAllCandidate): boolean {
  return oclselBlocks(item.flags, actor.class)
}

/** OGOODO·OEVILO 성향 — 단일 착용과 달리 튕기지 않고 건너뛴다(command3.c:395-405). */
function skipsAlignment({ item, actor }: WearAllCandidate): boolean {
  return !alignmentAllowed(item.flags, actor.alignment)
}

/** OSIZE — 단일 착용과 달리 INVINCIBLE 예외가 없다(command3.c:408-431). */
function skipsSize({ item, actor }: WearAllCandidate): boolean {
  return !sizeAllowed(item.flags, actor.race)
}

/**
 * 슬롯 앞 규칙 — 오라클 순서. 범위 밖 wearflag 규칙이 맨 앞이라 뒤 규칙과 슬롯 해석은 유효 wearflag만 본다
 * (`some`이 첫 true에서 멈춘다). 규칙 하나가 함수 하나다(D19 — `wearGate`를 재사용하지 않는다).
 */
const WEAR_ALL_PRE_SLOT_RULES: readonly WearAllSkipRule[] = [
  skipsUnwearableFlag,
  skipsInvisible,
  skipsMageArmor,
  skipsGender,
  skipsMarriedOnly,
  skipsOverShots,
  skipsOverAc,
  skipsLevel,
]

/** 슬롯 뒤 규칙 — 슬롯을 얻은 후보에만 적용한다(command3.c:383-431). */
const WEAR_ALL_POST_SLOT_RULES: readonly WearAllSkipRule[] = [
  skipsBroken,
  skipsClass,
  skipsAlignment,
  skipsSize,
]

/**
 * `모두` 착용 계획 — 오라클 `wear_all`(command3.c:287-477). 미착용 소지품을 순서대로 돌며 건너뛰기 규칙에 하나라도
 * 걸리면 안내 없이 남기고, 통과하면 빈 첫 슬롯에 입힌 새 문서(`equipped:true, slot`)를 만든다. 통과할 때마다 점유
 * 슬롯을 누적하므로 뒤 후보의 슬롯 판정은 앞서 입은 것을 본다. 소각·튕김은 없다(D19).
 *
 * 결과는 소지품 순서다. 빈 배열이면 입을 것이 없다(`nothing-to-wear`는 호출부가 사상한다).
 * 순수 함수 — 입력을 변형하지 않는다.
 */
export function planWearAll(input: WearAllInput): readonly ObjectInstance[] {
  const { inventory, observerFlags, actor } = input
  const occupied = new Set(wornBySlot(inventory).keys())
  const planned: ObjectInstance[] = []
  for (const item of inventory) {
    if (item.equipped !== false) continue
    const candidate: WearAllCandidate = { item, actor, observerFlags, occupied }
    if (WEAR_ALL_PRE_SLOT_RULES.some((skips) => skips(candidate))) continue
    // 목·손가락 만석과 단일 슬롯 점유 — 누적한 점유 슬롯에 빈 칸이 없으면 건너뛴다(command3.c:356-381).
    const slot = resolveSlot(item.wearflag, occupied)
    if (slot === null) continue
    if (WEAR_ALL_POST_SLOT_RULES.some((skips) => skips(candidate))) continue
    occupied.add(slot)
    planned.push({ ...item, equipped: true, slot })
  }
  return planned
}
