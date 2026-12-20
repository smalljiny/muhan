import type { ObjectProperties } from 'shared'

import {
  ARMOR,
  BLUNT,
  KEY,
  LIGHTSOURCE,
  MISSILE,
  POLE,
  SHARP,
  THRUST,
  WAND,
} from '../items/taxonomy.js'
import {
  F_ISSET,
  OCONTN,
  OEVILO,
  OGOODO,
  OHIDDN,
  OINVIS,
  OSCENE,
  PDINVI,
  PKNOWA,
} from '../world/hexFlags.js'

/** 내용물 한 개 — 이름과 가시성 판정용 flags만 쓴다. */
export type LookItemContent = Pick<ObjectProperties, 'name' | 'flags'>

/**
 * 봐 아이템 판정 입력 — 소지품(`ObjectInstance`)·착용품·바닥(`ItemInstance`) 공통 형태에서
 * 판정에 쓰는 필드만 고른다.
 */
export type LookItemInput = Pick<
  ObjectProperties,
  'description' | 'type' | 'flags' | 'shotscur' | 'shotsmax'
> & { readonly contains: readonly LookItemContent[] }

export type LookWeaponClass = 'sharp' | 'thrust' | 'blunt' | 'pole' | 'missile'
export type LookItemCondition = 'broken' | 'worn'

/**
 * 봐 아이템 판정 결과. 문구는 클라이언트가 그린다.
 *
 * - `description`: 원문 묘사(빈 문자열이면 클라이언트가 "특별한 점이 없습니다."로 바꾼다).
 * - `contents`: OCONTN일 때만 배열, 아니면 null. 같은 이름을 묶지 않는다(스펙 D1).
 */
export type LookItemJudgement = {
  readonly description: string
  readonly goodGlow: boolean
  readonly evilGlow: boolean
  readonly contents: readonly string[] | null
  readonly weaponClass: LookWeaponClass | null
  readonly condition: LookItemCondition | null
}

// 무기 type → 종류(command2.c:142-148 switch).
const WEAPON_CLASS_BY_TYPE: Readonly<Record<number, LookWeaponClass>> = {
  [SHARP]: 'sharp',
  [THRUST]: 'thrust',
  [BLUNT]: 'blunt',
  [POLE]: 'pole',
  [MISSILE]: 'missile',
}

// 무기 밖에서 내구도를 보이는 type(command2.c:151-153).
const CONDITION_TYPES: ReadonlySet<number> = new Set([ARMOR, LIGHTSOURCE, WAND, KEY])

/**
 * 원본 `look`의 아이템 갈래(command2.c:121-158)를 판정한다. `observerFlags`는 관찰자 P-flag hex다
 * (PKNOWA 광채, PDINVI 투명 내용물). 게시판·지도 두루마리 특수 처리는 하지 않는다(스펙 D3).
 */
export function judgeLookItem(item: LookItemInput, observerFlags: string): LookItemJudgement {
  const knowsAura = F_ISSET(observerFlags, PKNOWA)
  return {
    description: item.description,
    goodGlow: knowsAura && F_ISSET(item.flags, OGOODO),
    evilGlow: knowsAura && F_ISSET(item.flags, OEVILO),
    contents: F_ISSET(item.flags, OCONTN)
      ? listContents(item.contains, F_ISSET(observerFlags, PDINVI))
      : null,
    weaponClass: item.type <= MISSILE ? (WEAPON_CLASS_BY_TYPE[item.type] ?? null) : null,
    condition: judgeCondition(item),
  }
}

// list_obj(object.c:174-200) 가시성 — OHIDDN·OSCENE은 늘, OINVIS는 PDINVI 없는 관찰자에게만 뺀다.
function listContents(contains: readonly LookItemContent[], seesInvisible: boolean): string[] {
  return contains
    .filter(
      (content) =>
        (seesInvisible || !F_ISSET(content.flags, OINVIS)) &&
        !F_ISSET(content.flags, OHIDDN) &&
        !F_ISSET(content.flags, OSCENE),
    )
    .map((content) => content.name)
}

// 내구도 — `shotscur < 1` 부서짐, `shotscur <= shotsmax/10`(C 정수 나눗셈) 곧 부서짐(command2.c:154-157).
function judgeCondition(item: LookItemInput): LookItemCondition | null {
  if (item.type > MISSILE && !CONDITION_TYPES.has(item.type)) return null
  if (item.shotscur < 1) return 'broken'
  if (item.shotscur <= Math.trunc(item.shotsmax / 10)) return 'worn'
  return null
}
