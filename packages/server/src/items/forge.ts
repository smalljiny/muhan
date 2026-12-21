import { FORGE_TEXT, type ForgeVariant, type ItemInstance, type RoomNode } from 'shared'
import {
  ASSASSIN,
  BARBARIAN,
  CLERIC,
  FIGHTER,
  MAGE,
  PALADIN,
  RANGER,
  THIEF,
} from '../combat/constants.js'
import { hasFlag } from '../world/door.js'
import { F_SET } from '../world/hexFlags.js'
import { RFORGE } from '../world/roomFlags.js'
import { OCLSEL, OENCHA } from './flags.js'

/**
 * 대장간 순수 판정·제작 — 원본 `forge`·`select_arm`(command7.c:669-861)과
 * `newforge`·`select_newarm`(:871-1103)의 방 게이트·금강석 직업 제한·재료·담금질 표를 옮긴다.
 *
 * 원본의 줄 입력 대화는 클라이언트 composer가 맡고, 서버는 확정 때 이 함수들로 다시 판정한다.
 * 무작위·대기·경험치가 원본에 없어 rng·시각을 받지 않는다. 모든 함수는 입력을 바꾸지 않는다.
 */

/** 템플릿 기준 번호 — 종류 1~5가 900~904(무명도·검·봉·창·궁)다(command7.c:722·939). */
export const FORGE_TEMPLATE_BASE = 900

/** 무기만들기가 되는 유일한 방 — 안개도시 대장간(command7.c:892). */
export const NEWFORGE_ROOM_ID = 611

/** 재료 한 칸 — 덮어쓸 주사위, 값, 더할 플래그 비트. 없는 주사위는 템플릿 값을 둔다. */
export interface ForgeMaterial {
  readonly ndice?: number
  readonly sdice: number
  readonly pdice?: number
  readonly cost: number
  readonly flags: readonly number[]
}

/** 담금질 한 칸 — 사용회수(`shotsmax = shotscur`)와 값. */
export interface ForgeTemper {
  readonly shots: number
  readonly cost: number
}

/** 명령 하나의 표 — 재료 1~3, 담금질 1~5가 배열 0번부터 들어 있다. */
export interface ForgeRecipe {
  readonly materials: readonly ForgeMaterial[]
  readonly tempers: readonly ForgeTemper[]
}

/** 금강석 — 자객·권법가·검사·포졸·도둑만 무장한다(command7.c:757-762). */
const DIAMOND_FLAGS = [
  OCLSEL,
  OCLSEL + ASSASSIN,
  OCLSEL + BARBARIAN,
  OCLSEL + FIGHTER,
  OCLSEL + RANGER,
  OCLSEL + THIEF,
] as const

/**
 * 재료·담금질 표. 무기만들기 담금질 메뉴는 100·300·500·700·900번이라 쓰지만 코드는
 * 100~500을 넣는다 — 수치는 코드를 따른다(D9).
 */
export const FORGE_RECIPES: Readonly<Record<ForgeVariant, ForgeRecipe>> = {
  forge: {
    materials: [
      { sdice: 3, cost: 50000, flags: [] }, // command7.c:742-745
      { sdice: 4, cost: 200000, flags: [] }, // command7.c:746-749
      { sdice: 5, cost: 300000, flags: DIAMOND_FLAGS }, // command7.c:750-764
    ],
    tempers: [
      { shots: 100, cost: 50000 }, // command7.c:781-784
      { shots: 200, cost: 200000 }, // command7.c:786-789
      { shots: 300, cost: 500000 }, // command7.c:791-794
      { shots: 400, cost: 1000000 }, // command7.c:796-799
      { shots: 500, cost: 2000000 }, // command7.c:801-804
    ],
  },
  newforge: {
    materials: [
      { ndice: 4, sdice: 5, pdice: 5, cost: 1000000, flags: [OENCHA] }, // command7.c:964-969
      { ndice: 5, sdice: 5, pdice: 5, cost: 2000000, flags: [OENCHA] }, // command7.c:971-976
      { ndice: 6, sdice: 5, pdice: 5, cost: 3000000, flags: [OENCHA] }, // command7.c:978-983
    ],
    tempers: [
      { shots: 100, cost: 1000000 }, // command7.c:1005-1008
      { shots: 200, cost: 2000000 }, // command7.c:1010-1013
      { shots: 300, cost: 3000000 }, // command7.c:1016-1019
      { shots: 400, cost: 4000000 }, // command7.c:1022-1025
      { shots: 500, cost: 5000000 }, // command7.c:1028-1031
    ],
  },
}

/** 방 게이트 결과. */
export type ForgeRoomResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string }

/** 재료·담금질 선택(메뉴 번호, 1부터). */
export interface ForgeChoice {
  readonly material: number
  readonly temper: number
}

/**
 * 방 게이트 — E1 대장간(RFORGE) 아님(command7.c:683·887), E2 무기만들기는 611만(:892).
 * E1을 먼저 본다.
 */
export function judgeForgeRoom(
  room: Pick<RoomNode, 'roomId' | 'flags'>,
  variant: ForgeVariant,
): ForgeRoomResult {
  if (!hasFlag(room.flags, RFORGE)) return { ok: false, message: FORGE_TEXT.notForge }
  if (variant === 'newforge' && room.roomId !== NEWFORGE_ROOM_ID) {
    return { ok: false, message: FORGE_TEXT.cannotMakeHere }
  }
  return { ok: true }
}

/** 금강석 직업 제한 — 제련만 불제자·도술사·무사를 막는다(command7.c:751). 무기만들기는 직업 조건이 없다. */
export function isForgeClassBarred(cls: number, variant: ForgeVariant): boolean {
  return variant === 'forge' && (cls === CLERIC || cls === PALADIN || cls === MAGE)
}

/** 표 한 칸을 꺼낸다. 메뉴 번호가 표 밖이면 RangeError(와이어 스키마가 먼저 막는다). */
function pick<T>(rows: readonly T[], n: number, label: string): T {
  const row = Number.isInteger(n) ? rows[n - 1] : undefined
  if (row === undefined) throw new RangeError(`forge ${label} out of range: ${n}`)
  return row
}

/** 메뉴 번호 두 개를 재료·담금질 표 칸으로 바꾼다. */
function resolveChoice(variant: ForgeVariant, choice: ForgeChoice) {
  const recipe = FORGE_RECIPES[variant]
  return {
    material: pick(recipe.materials, choice.material, 'material'),
    temper: pick(recipe.tempers, choice.temper, 'temper'),
  }
}

/** 재료값 + 담금질값(command7.c:842·1083의 `sum`). */
export function forgeCost(variant: ForgeVariant, material: number, temper: number): number {
  const rows = resolveChoice(variant, { material, temper })
  return rows.material.cost + rows.temper.cost
}

/**
 * 템플릿 복사본에 재료·담금질·이름을 덮어쓴 새 물건을 만든다(command7.c:743-832·964-1068).
 * 주사위는 재료 표 값, 사용회수는 담금질 표 값, flags는 재료 비트를 `F_SET`으로 더한다.
 * 나머지 필드는 입력 그대로이고 `keys`·`contains`는 새 배열이다.
 */
export function craftForgedItem(
  item: ItemInstance,
  variant: ForgeVariant,
  choice: ForgeChoice,
  name: string,
): ItemInstance {
  const { material, temper } = resolveChoice(variant, choice)
  return {
    ...item,
    keys: [...item.keys],
    contains: [...item.contains],
    name,
    ndice: material.ndice ?? item.ndice,
    sdice: material.sdice,
    pdice: material.pdice ?? item.pdice,
    shotsmax: temper.shots,
    shotscur: temper.shots,
    flags: material.flags.reduce((hex, bit) => F_SET(hex, bit), item.flags),
  }
}
