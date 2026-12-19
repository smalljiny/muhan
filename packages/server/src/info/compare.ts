import { ASSASSIN, FIGHTER, INVINCIBLE, PALADIN, RANGER, THIEF } from '../combat/constants.js'
import type { ObjectStats } from '../items/objectTemplate.js'
import { ARMOR, BODY } from '../items/taxonomy.js'

/** 비교 판정에 필요한 아이템 스탯만 고른 형태. */
export type CompareItem = Pick<
  ObjectStats,
  'type' | 'wearflag' | 'armor' | 'ndice' | 'sdice' | 'pdice'
>

/** INVINCIBLE 이상 관찰자에게 보이는 직업별 무장 레벨(command12.c:63-66). */
export type ComparePerClass = {
  readonly fighter: number
  readonly assassinThief: number
  readonly paladinRanger: number
  readonly others: number
}

/**
 * 비교 판정 결과. `minLevel`이 null이면 "누구나 입을/무장할 수 있습니다."다.
 * `unsupported`는 무기·방어구 밖 아이템이다("무기나 방어구만 가능합니다.").
 */
export type CompareJudgement =
  | { readonly kind: 'armor'; readonly minLevel: number | null }
  | {
      readonly kind: 'weapon'
      readonly minLevel: number | null
      readonly perClass: ComparePerClass | null
    }
  | { readonly kind: 'unsupported' }

// 원본 문턱 — 방어구 `check_ac > 29`(:46), 무기 `check_dmg > 15`(:62·68).
const ARMOR_LEVEL_THRESHOLD = 29
const WEAPON_DAMAGE_THRESHOLD = 15
// 원본 방어구 계수 — BODY는 ×2, 그 밖 착용 위치는 ×5(:42-44).
const BODY_ARMOR_FACTOR = 2
const OTHER_ARMOR_FACTOR = 5
// 원본 무기 레벨 계수 — 피해 기대치 ×3(:64-69).
const WEAPON_LEVEL_FACTOR = 3
// 원본 직업 보정 — FIGHTER −7, ASSASSIN·THIEF −3, PALADIN·RANGER −2(:55-59).
const FIGHTER_DAMAGE_BONUS = 7
const ASSASSIN_THIEF_DAMAGE_BONUS = 3
const PALADIN_RANGER_DAMAGE_BONUS = 2

/**
 * 원본 `obj_compare`(command12.c:20-80)의 방어구·무기 판정. 관찰자 `observerClass`로 직업 보정을 한다.
 * 문구·아이템 해석·인자 검사는 핸들러 몫이다.
 */
export function judgeCompare(item: CompareItem, observerClass: number): CompareJudgement {
  if (item.type === ARMOR) {
    const factor = item.wearflag === BODY ? BODY_ARMOR_FACTOR : OTHER_ARMOR_FACTOR
    const checkAc = item.armor * factor
    return { kind: 'armor', minLevel: checkAc > ARMOR_LEVEL_THRESHOLD ? checkAc : null }
  }
  if (item.type > ARMOR) return { kind: 'unsupported' }

  const checkDmg = adjustDamage(item.ndice * item.sdice + item.pdice, observerClass)
  if (observerClass >= INVINCIBLE) {
    // INVINCIBLE 이상은 보정 대상 직업이 아니라 checkDmg가 원값과 같다.
    const perClass =
      checkDmg > WEAPON_DAMAGE_THRESHOLD
        ? {
            fighter: (checkDmg - FIGHTER_DAMAGE_BONUS) * WEAPON_LEVEL_FACTOR,
            assassinThief: (checkDmg - ASSASSIN_THIEF_DAMAGE_BONUS) * WEAPON_LEVEL_FACTOR,
            paladinRanger: (checkDmg - PALADIN_RANGER_DAMAGE_BONUS) * WEAPON_LEVEL_FACTOR,
            others: checkDmg * WEAPON_LEVEL_FACTOR,
          }
        : null
    return { kind: 'weapon', minLevel: null, perClass }
  }
  const minLevel = checkDmg > WEAPON_DAMAGE_THRESHOLD ? checkDmg * WEAPON_LEVEL_FACTOR : null
  return { kind: 'weapon', minLevel, perClass: null }
}

// 원본 순서대로 직업 보정을 차감한다(command12.c:55-59).
function adjustDamage(damage: number, observerClass: number): number {
  let adjusted = damage
  if (observerClass === FIGHTER) adjusted -= FIGHTER_DAMAGE_BONUS
  if (observerClass === ASSASSIN || observerClass === THIEF) adjusted -= ASSASSIN_THIEF_DAMAGE_BONUS
  if (observerClass === PALADIN || observerClass === RANGER) adjusted -= PALADIN_RANGER_DAMAGE_BONUS
  return adjusted
}
