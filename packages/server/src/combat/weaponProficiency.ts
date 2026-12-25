import type { Character } from 'shared'
import { ASSASSIN, BARBARIAN, CLERIC, MAGE, PALADIN, RANGER, THIEF } from './constants.js'

/**
 * 무기 숙련 순수 모듈 — 직업별 환산(player.c:1120-1194), 시작값, 증가.
 *
 * 누적값은 캐릭터 문서의 `weaponProficiency`에만 있다. 필드가 없는 문서가 있으므로 읽는 쪽은 모두
 * `weaponProficiencyOf`를 거친다.
 */

/** 도·검·봉·창·궁 누적값. */
export type WeaponProficiency = NonNullable<Character['weaponProficiency']>

/** 숙련 칸 번호 — 도 0·검 1·봉 2·창 3·궁 4. */
export type WeaponIndex = 0 | 1 | 2 | 3 | 4

/** 생성 때 고른 무기의 시작 누적값(command1.c:290-298). */
const STARTING_PROFICIENCY = 1024

/** 마지막 임계(5억) 이상의 환산값. 원본은 정의되지 않은 동작이라 `mprofic`과 같이 110으로 정한다. */
const PROFIC_MAX = 110

// 직업별 prof_array[12](player.c:1128-1181). 5076·3939232는 다른 줄의 배수 관계와 어긋나지만 원본 값이다.
// prettier-ignore
const PROF_FIGHTER = [0, 768, 1024, 1440, 1910, 16000, 31214, 167000, 268488, 695000, 934808, 500000000]
// prettier-ignore
const PROF_BARBARIAN = [0, 1536, 2048, 2880, 3820, 32000, 62428, 334000, 536976, 1390000, 1869616, 500000000]
// prettier-ignore
const PROF_THIEF = [0, 2304, 3072, 4320, 5730, 48000, 93642, 501000, 805464, 2085000, 2804424, 500000000]
// prettier-ignore
const PROF_CLERIC = [0, 3072, 4096, 5076, 7640, 64000, 124856, 668000, 1073952, 2780000, 3939232, 500000000]
// prettier-ignore
const PROF_MAGE = [0, 5376, 7168, 10080, 13370, 112000, 218498, 1169000, 1879416, 4865000, 6543656, 500000000]

/** 직업 → 임계표. 검사·무적·초인·부운영자·운영자는 기본 표를 쓴다. */
function profArray(cls: number): readonly number[] {
  switch (cls) {
    case BARBARIAN:
      return PROF_BARBARIAN
    case THIEF:
    case RANGER:
      return PROF_THIEF
    case CLERIC:
    case PALADIN:
    case ASSASSIN:
      return PROF_CLERIC
    case MAGE:
      return PROF_MAGE
    default:
      return PROF_FIGHTER
  }
}

/** 누적값을 직업별 임계표의 구간에서 선형 보간해 0~110 숙련 백분율로 바꾼다(정수 버림). */
export function profic(cls: number, value: number): number {
  const thresholds = profArray(cls)
  for (let i = 0; i < 11; i += 1) {
    const lo = thresholds[i]
    const hi = thresholds[i + 1]
    if (lo !== undefined && hi !== undefined && value < hi) {
      return 10 * i + Math.trunc(((value - lo) * 10) / (hi - lo))
    }
  }
  return PROFIC_MAX
}

/** 캐릭터의 누적값 다섯 칸. 필드가 없으면 생성 때 고른 무기 칸만 1024이고, 고른 무기도 없으면 모두 0이다. */
export function weaponProficiencyOf(character: Character): Readonly<WeaponProficiency> {
  if (character.weaponProficiency !== undefined) return character.weaponProficiency
  const start = (choice: number): number => (character.weapon === choice ? STARTING_PROFICIENCY : 0)
  return [start(1), start(2), start(3), start(4), start(5)]
}

/** 무기 종류 → 숙련 칸. 4를 넘는 종류는 궁(4)으로 읽고 쓴다(스펙 D5). */
export function weaponIndexOf(type: number): WeaponIndex {
  return Math.min(type, 4) as WeaponIndex
}

/** 안전한 정수 상한에서 멈추는 덧셈. */
function addCapped(value: number, amount: number): number {
  return Math.min(value + amount, Number.MAX_SAFE_INTEGER)
}

/**
 * 한 칸에 `amount`(0 이상 정수)를 더한 새 문서를 돌려준다. 양이 0이면 같은 참조라 호출부가 저장 표시를 건너뛸 수 있다.
 */
export function growWeaponProficiency(
  character: Character,
  index: WeaponIndex,
  amount: number,
): Character {
  if (amount === 0) return character
  const next: WeaponProficiency = [...weaponProficiencyOf(character)]
  next[index] = addCapped(next[index], amount)
  return { ...character, weaponProficiency: next }
}

/** 다섯 칸에 같은 몫(0 이상 정수)을 더한 새 튜플(command10.c:376-398 `add_prof`의 무기 부분). */
export function addProficiencyShare(character: Character, share: number): WeaponProficiency {
  const [sharp, thrust, blunt, pole, missile] = weaponProficiencyOf(character)
  return [
    addCapped(sharp, share),
    addCapped(thrust, share),
    addCapped(blunt, share),
    addCapped(pole, share),
    addCapped(missile, share),
  ]
}
