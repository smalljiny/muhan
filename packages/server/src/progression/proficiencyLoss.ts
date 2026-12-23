import type { Character } from 'shared'
import { weaponProficiencyOf, type WeaponProficiency } from '../combat/weaponProficiency.js'

/**
 * 숙련 하향 순수 모듈 — 무기 숙련 다섯 칸과 마법 영역 네 칸을 함께 줄인다.
 *
 * - `lowerProficiency`: 잃은 경험치만큼 줄인다(command10.c:324-372 `lower_prof`).
 * - `lowerProficiencyOnDeath`: 숙련 합이 경험치 + 1024를 넘는 만큼 줄인다(creature.c:415-454).
 *
 * 두 규칙은 줄일 양만 다르고 나누는 방식은 같다. 입력을 바꾸지 않으며, 아홉 칸이 그대로면 같은 참조를
 * 돌려주므로 바뀐 것이 없는 문서에 `weaponProficiency`가 새로 생기지 않는다.
 */

/** 도·검·봉·창·궁, 땅·바람·불·물 순서의 아홉 칸. */
type ProficiencyCells = readonly [...WeaponProficiency, ...Character['realm']]

const CELL_COUNT = 9
const WEAPON_COUNT = 5

/** 남은 양이 이 값 이하면 더 나누지 않는다. */
const UNDIVIDED_REMAINDER = 9

/** 가장 큰 무기 칸의 하한이자, 사망 때 경험치보다 더 가질 수 있는 숙련의 양. */
const PROFICIENCY_FLOOR = 1024

function cellsOf(character: Character): ProficiencyCells {
  return [...weaponProficiencyOf(character), ...character.realm]
}

function sumOf(cells: readonly number[]): number {
  return cells.reduce((sum, value) => sum + value, 0)
}

/** 아홉 칸을 한 번 돌며 남은 양을 고르게 뺀다. 칸이 모자라 빼지 못한 만큼은 다음 칸으로 넘긴다. */
function drainOnce(
  cells: readonly number[],
  amount: number,
): { cells: readonly number[]; remaining: number; exhausted: number } {
  let remaining = amount
  let exhausted = 0
  const next = cells.map((value, index) => {
    const share = Math.trunc(remaining / (CELL_COUNT - index))
    if (share > value) exhausted += 1
    const taken = Math.min(share, value)
    remaining -= taken
    return value - taken
  })
  return { cells: next, remaining, exhausted }
}

/** 남은 양이 9 이하가 되거나 한 바퀴에서 아홉 칸이 모두 모자랄 때까지 되풀이한다. */
function drain(cells: readonly number[], amount: number): readonly number[] {
  let state = { cells, remaining: amount, exhausted: 0 }
  while (state.remaining > UNDIVIDED_REMAINDER && state.exhausted < CELL_COUNT) {
    state = drainOnce(state.cells, state.remaining)
  }
  return state.cells
}

/** 가장 큰 무기 칸(같으면 앞 칸)을 1024 이상으로 둔다. 줄일 양이 없어도 적용된다. */
function raiseBestWeapon(cells: readonly number[]): readonly number[] {
  const best = Math.max(...cells.slice(0, WEAPON_COUNT))
  if (best >= PROFICIENCY_FLOOR) return cells
  const bestIndex = cells.indexOf(best)
  return cells.map((value, index) => (index === bestIndex ? PROFICIENCY_FLOOR : value))
}

function applyLoss(character: Character, before: ProficiencyCells, amount: number): Character {
  const after = raiseBestWeapon(drain(before, amount))
  if (after.every((value, index) => value === before[index])) return character
  // 위 단계는 모두 칸 수와 순서를 지키는 map이라 아홉 칸 튜플로 되돌려도 안전하다.
  const [sharp, thrust, blunt, pole, missile, ...realm] = after as ProficiencyCells
  return { ...character, weaponProficiency: [sharp, thrust, blunt, pole, missile], realm }
}

/**
 * 잃은 경험치만큼 숙련을 줄인다. 숙련 합보다 많이 줄이지 않는다.
 *
 * 잃은 경험치가 0이면 입력을 그대로 돌려준다. 원본은 이때도 가장 큰 무기 칸을 1024로 올리지만 경험치 0인
 * 캐릭터에서만 생기는 일이라 옮기지 않는다(combat.md "숙련 하향" D3).
 */
export function lowerProficiency(character: Character, lostExp: number): Character {
  if (lostExp <= 0) return character
  const cells = cellsOf(character)
  return applyLoss(character, cells, Math.min(lostExp, sumOf(cells)))
}

/** 숙련 합이 `경험치 + 1024`를 넘는 만큼 줄인다. 경험치 손실과 레벨 하한을 적용한 문서를 넘겨야 한다. */
export function lowerProficiencyOnDeath(character: Character): Character {
  const cells = cellsOf(character)
  const excess = sumOf(cells) - character.experience - PROFICIENCY_FLOOR
  return applyLoss(character, cells, Math.max(0, excess))
}
