/**
 * roomSight — 방 표시의 광원·실명 시야 판정(순수 함수).
 *
 * 원본 `display_rom`의 게이트(room.c:520-547)와 `has_light`(player.c:1404-1430)를 옮긴다.
 * 결과는 `'clear'`(방을 그대로 보인다)·`'dark'`(너무 어둡다)·`'blind'`(눈이 멀었다) 셋이다.
 *
 * 계층 규칙: `world/`는 `combat/`을 import하지 않는다. 그래서 CARETAKER 비교값을
 * `SIGHT_CARETAKER_CLASS`로 따로 두고, `combat/constants.ts`의 `CARETAKER`와의 일치는 테스트가 고정한다.
 */
import type { ObjectInstance } from 'shared'
import { DWARF, ELF } from '../items/flags.js'
import { LIGHTSOURCE } from '../items/taxonomy.js'
import { hasFlag } from './door.js'
import { F_ISSET, OLIGHT, PBLIND, PLIGHT } from './hexFlags.js'
import { RDARKN, RDARKR } from './roomFlags.js'

/** 시야 판정 결과. */
export type Sight = 'clear' | 'dark' | 'blind'

/** 관찰자 시야 특성 — 종족·직업과 본인 빛 여부(`hasLight` 결과). */
export interface SightTraits {
  readonly race: number
  readonly charClass: number
  readonly hasLight: boolean
}

/** 빛 판정 후보 — 착용 물건에서 필요한 필드만 뽑은 것. */
export type LightCandidate = Pick<ObjectInstance, 'flags' | 'type' | 'shotscur'>

/**
 * 어둠 예외 직업 하한 — 원본 `CARETAKER 10`(mtype.h:103). `class >= CARETAKER`면 어두운 방도 본다(room.c:534).
 * 값은 `combat/constants.ts`의 `CARETAKER`와 같다(계층 규칙 때문에 import하지 않고 테스트로 고정).
 */
export const SIGHT_CARETAKER_CLASS = 10

/** RDARKN 방이 어두워지는 밤 시각인지 — 원본 `t<6 || t>20`(room.c:522). */
function isNight(hour: number): boolean {
  return hour < 6 || hour > 20
}

/**
 * 방이 지금 어두운지 판정한다 — `RDARKR || (RDARKN && (hour < 6 || hour > 20))`(room.c:521-522).
 * `hour`는 게임 시각(`Time % 24`)이다.
 */
export function isRoomDark(roomFlags: readonly number[], hour: number): boolean {
  if (hasFlag(roomFlags, RDARKR)) return true
  return hasFlag(roomFlags, RDARKN) && isNight(hour)
}

/**
 * 생물이 빛을 내는지 판정한다(player.c:1404-1430 `has_light`).
 *
 * `equipped`에는 착용(`equipped === true`) 물건만 넘긴다 — 후보 수집은 호출자 몫이다.
 * OLIGHT 물건이 LIGHTSOURCE가 아니거나 `shotscur > 0`이면 빛이고, P-flag에 PLIGHT가 있어도 빛이다.
 * 원본 반환값의 칸 번호는 연료 감소만 쓰므로 여기서는 참·거짓만 돌려준다.
 */
export function hasLight(flags: string, equipped: readonly LightCandidate[]): boolean {
  const litItem = equipped.some(
    (obj) => F_ISSET(obj.flags, OLIGHT) && (obj.type !== LIGHTSOURCE || obj.shotscur > 0),
  )
  return litItem || F_ISSET(flags, PLIGHT)
}

/**
 * 관찰자의 방 시야를 정한다(room.c:520-547). 첫 일치에서 멈춘다.
 *
 * 1. PBLIND → `'blind'`
 * 2. 방이 밝음 → `'clear'`
 * 3. 관찰자 본인 빛 → `'clear'`
 * 4. ELF·DWARF 또는 `class >= CARETAKER` → `'clear'`(room.c:532-535)
 * 5. 방의 다른 점유자 중 빛 → `'clear'`(room.c:524-531, 은신·투명 여부와 무관)
 * 6. 그 밖 → `'dark'`
 *
 * 원본(room.c:520-547)의 순서는 관찰자 빛 → 다른 점유자의 빛 → 종족·직업이고, 마지막에 `!light || PBLIND`로
 * PBLIND를 다시 본다. 두 곳을 바꿨고 결과는 같다.
 * - 실명을 먼저 본다 — 실명이면 빛과 무관하게 같은 결과(실명 문구)로 끝난다.
 * - 종족·직업을 다른 점유자의 빛보다 먼저 본다 — 둘 다 결과가 "보인다"이고 부수 효과가 없다. 점유자를 모두
 *   돌아보는 비싼 판정을 어둠을 보는 관찰자 때문에 하지 않으려는 것이다.
 *
 * `observerTraits`는 실명이 아닌 관찰자가 어두운 방에 있을 때만 1회 부른다. `anyOccupantLit`은 그중 관찰자
 * 본인에게 빛이 없고 어둠을 보는 종족·직업도 아닐 때만 부른다.
 */
export function judgeSight(input: {
  observerFlags: string
  observerTraits: () => SightTraits
  roomDark: boolean
  anyOccupantLit: () => boolean
}): Sight {
  const { observerFlags, observerTraits, roomDark, anyOccupantLit } = input
  if (F_ISSET(observerFlags, PBLIND)) return 'blind'
  if (!roomDark) return 'clear'
  const observer = observerTraits()
  if (observer.hasLight) return 'clear'
  if (observer.race === DWARF || observer.race === ELF) return 'clear'
  if (observer.charClass >= SIGHT_CARETAKER_CLASS) return 'clear'
  if (anyOccupantLit()) return 'clear'
  return 'dark'
}
