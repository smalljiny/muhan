import type { AppraiseResult, AppraiseTrait } from 'shared'
import { INVINCIBLE, THIEF } from '../combat/constants.js'
import { OENCHA, OEVILO, OGOODO, ONOFEM, ONOMAG, ONOMAL } from '../items/flags.js'
import type { ObjectStats } from '../items/objectTemplate.js'
import {
  ARMOR,
  BLUNT,
  CONTAINER,
  CONTAINER2,
  KEY,
  LIGHTSOURCE,
  MISC,
  MISSILE,
  MONEY,
  POLE,
  POTION,
  SCROLL,
  SHARP,
  THRUST,
  WAND,
} from '../items/taxonomy.js'
import { F_ISSET } from '../world/hexFlags.js'

/**
 * 감정 순수 판정 — 원본 `info_obj`(command3.c:958-1045, item-burn-appraise 스펙 §1.1.2·§3.3).
 *
 * - 거부 문구(1~3행)는 `APPRAISE_MESSAGES`, 직업 게이트(1행)는 `isAppraiser`, 값(4~7행)은 `judgeAppraise`다.
 * - 서버는 값만 싣는다. 종류 이름·방어력 0 채움·특성 줄은 클라이언트가 그린다(D10).
 * - 원본 특성 판정 `strlen(str) > 11`(EUC-KR 바이트)은 "항목이 하나 이상"과 같아 traits 배열로 싣는다(D11).
 * - 상점의 품목(`shop:list`)도 여기의 type 표로 상품의 종류를 정한다(`itemKind`).
 */

/** 감정 거부 원문(끝 마침표 보존). */
export const APPRAISE_MESSAGES = {
  /** command3.c:971 — 직업 검사는 인자 검사보다 먼저다. */
  notThief: '도둑만 물건을 감정할수 있습니다.',
  /** command3.c:976 */
  noArg: '무엇을 감정하실려구요?',
  /** command3.c:985 — 띄어쓰기 없는 "그런것을"(비교 문구와 다르다). */
  notCarried: '당신은 그런것을 갖고 있지 않습니다.',
} as const

/** 원본 `class != THIEF && class < INVINCIBLE`의 부정 — 도둑이거나 INVINCIBLE 이상이면 감정할 수 있다. */
export function isAppraiser(characterClass: number): boolean {
  return characterClass === THIEF || characterClass >= INVINCIBLE
}

/** 감정 판정 입력 — 사용회수는 인스턴스, 나머지는 스탯 투영에서 읽는다(`EquippedPair`가 구조적으로 맞는다). */
export type AppraiseInput = {
  readonly instance: { readonly shotscur: number }
  readonly template: Pick<
    ObjectStats,
    'name' | 'type' | 'sdice' | 'ndice' | 'pdice' | 'adjustment' | 'armor' | 'flags'
  >
}

type AppraiseCategory = AppraiseResult['category']
type AppraiseWeaponClass = NonNullable<AppraiseResult['weaponClass']>

// 무기 type → 종류(command3.c:997-1003, 도·검·봉·창·궁).
const WEAPON_CLASS_BY_TYPE: Readonly<Record<number, AppraiseWeaponClass>> = {
  [SHARP]: 'sharp',
  [THRUST]: 'thrust',
  [BLUNT]: 'blunt',
  [POLE]: 'pole',
  [MISSILE]: 'missile',
}

// 무기 밖 type → 분류(command3.c:1014-1024). MONEY·CONTAINER2는 원본이 이름을 찍지 않는다.
const CATEGORY_BY_TYPE: Readonly<Record<number, Exclude<AppraiseCategory, 'weapon'>>> = {
  [ARMOR]: 'armor',
  [POTION]: 'potion',
  [SCROLL]: 'scroll',
  [WAND]: 'wand',
  [CONTAINER]: 'container',
  [MONEY]: 'none',
  [KEY]: 'key',
  [LIGHTSOURCE]: 'light',
  [MISC]: 'misc',
  [CONTAINER2]: 'none',
}

/** 품목에 싣는 종류 — 이름을 적을 수 있는 분류만이다. 무기는 `weapon` 대신 무기 종류로 적는다. */
type ItemKind = AppraiseWeaponClass | Exclude<AppraiseCategory, 'weapon' | 'misc' | 'none'>

/** 물건 type의 종류. 감정이 `모르겠음`으로 적거나 아무것도 적지 않는 type과 표에 없는 수는 null이다. */
export function itemKind(type: number): ItemKind | null {
  const weaponClass = WEAPON_CLASS_BY_TYPE[type]
  if (weaponClass !== undefined) return weaponClass
  const category = CATEGORY_BY_TYPE[type]
  return category === undefined || category === 'misc' || category === 'none' ? null : category
}

// 특성 비트 — 원본 strcat 순서(command3.c:1029-1034).
const TRAIT_BITS: readonly (readonly [number, AppraiseTrait])[] = [
  [ONOMAG, 'noMage'],
  [OGOODO, 'goodOnly'],
  [OEVILO, 'evilOnly'],
  [OENCHA, 'enchanted'],
  [ONOMAL, 'noMale'],
  [ONOFEM, 'noFemale'],
]

/** 감정 값 판정(command3.c:990-1043). 입력을 변형하지 않고 `info:result{action:'appraise'}`를 만든다. */
export function judgeAppraise({ instance, template }: AppraiseInput): AppraiseResult {
  const weaponClass = WEAPON_CLASS_BY_TYPE[template.type] ?? null
  const category: AppraiseCategory =
    weaponClass !== null ? 'weapon' : (CATEGORY_BY_TYPE[template.type] ?? 'none')
  const dice =
    weaponClass === null
      ? null
      : {
          sdice: template.sdice,
          ndice: template.ndice,
          pdice: template.pdice,
          adjustment: template.adjustment,
        }
  return {
    type: 'info:result',
    action: 'appraise',
    item: template.name,
    shotscur: instance.shotscur,
    category,
    weaponClass,
    dice,
    armor: category === 'armor' ? template.armor : null,
    traits: TRAIT_BITS.filter(([bit]) => F_ISSET(template.flags, bit)).map(([, trait]) => trait),
  }
}
