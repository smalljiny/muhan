import type { StealthRng } from './worldRng.js'

/**
 * 은신 순수 판정 — 숨어(hide)의 자기 은신·물건 숨기기 성공률과 대기 간격, 이동 은신 유지 굴림을 부수효과 없는
 * 함수로 이식한다.
 *
 * 오라클:
 *   - `command5.c:753-763` hide() 대기(LT_HIDES) — THIEF·ASSASSIN·RANGER 5초, 그 밖 15초.
 *   - `command5.c:765-796` hide() 자기 은신 성공률 — `L4 = trunc((level+3)/4)`, `B = bonus[dex]`.
 *       THIEF·ASSASSIN·class ≥ CARETAKER: `MIN(90, 5 + 6*L4 + 3*B)`
 *       RANGER: `5 + 10*L4 + 3*B` (상한 없음)
 *       그 밖: `MIN(90, 5 + 2*L4 + 3*B)`
 *     `mrand(1,100) <= chance`이면 성공.
 *   - `command5.c:811-825` hide() 물건 갈래 성공률 — 대기는 자기 은신과 함께 쓴다.
 *       THIEF·ASSASSIN: `MIN(90, 10 + 5*L4 + 5*B)`
 *       RANGER: `5 + 9*L4 + 3*B` (상한 없음)
 *       그 밖(CARETAKER 이상 포함): `MIN(90, 5 + 3*L4 + 3*B)`
 *     실명 상한이 없다. `mrand(1,100) <= chance`이면 성공.
 *   - `command2.c:467-492` move() 은신 분기 — 대상은 `(ASSASSIN || THIEF || class > INVINCIBLE) && PHIDDN`.
 *     chance = `MIN(85, 5 + 6*L4 + 3*B)`, `mrand(1,100) > chance`이면 은신을 잃는다(이동은 계속).
 *     대상이 아닌 숨은 이동자(INVINCIBLE 9·RANGER 포함)는 굴림 없이 은신을 잃는다.
 *   - `player.c:447-450` update_ply 만료 — 마지막 hide 후 300초.
 *
 * D6: dex 보너스 출처(유효 민첩 `effectiveStatsAt` + `bonusOf`)는 호출부가 정한다. 여기서는 `dexBonus`를 받기만 한다.
 * D7: 실명(PBLIND) 상한 20은 클래스 식 **뒤에** 적용한다. 그래서 RANGER의 100 초과 값도 20으로 잘린다.
 *
 * move() 실패 분기 안의 MBLOCK 루프는 원본에서 도달 불가라 옮기지 않는다(스펙 §1.1, D1).
 *
 * 계층 규약: `world/`는 `combat/`·`character/`를 import하지 않는다. 클래스 값은 아래 로컬 사본을 쓰고,
 * 테스트가 `combat/constants.ts` 값과 같음을 단언한다(moveGates.ts `MOVE_GATE_CLASS` 선례).
 * 굴림은 `worldRng.ts`의 `StealthRng` seam으로 주입받는다.
 */

/** 은신 판정이 읽는 class 값(mtype.h). combat/constants.ts의 로컬 사본. */
export const STEALTH_CLASS = {
  ASSASSIN: 1,
  RANGER: 7,
  THIEF: 8,
  INVINCIBLE: 9,
  CARETAKER: 10,
} as const

/** 은신 지속 시간(초) — update_ply가 마지막 hide 후 300초를 넘기면 PHIDDN을 끈다(player.c:447-450). */
export const HIDE_DURATION_SEC = 300

/** hide 대기 간격(초) — THIEF·ASSASSIN·RANGER(command5.c:761-763). */
const FAST_HIDE_WAIT_SEC = 5
/** hide 대기 간격(초) — 그 밖 클래스. */
const SLOW_HIDE_WAIT_SEC = 15
/** hide 성공률 상한(RANGER 제외) — 자기 은신과 물건 숨기기가 같다. */
const HIDE_CHANCE_CAP = 90
/** move 은신 유지 성공률 상한. */
const MOVE_STEALTH_CHANCE_CAP = 85
/** 실명 시 성공률 상한(클래스 식 뒤에 적용, D7). */
const BLIND_CHANCE_CAP = 20

/** hide 성공률 입력. `dexBonus`는 `bonus[dex]` 변환이 끝난 값이다. */
export interface HideInput {
  readonly class: number
  readonly level: number
  readonly dexBonus: number
  readonly blind: boolean
}

/** 물건 숨기기 성공률 입력 — 원본이 이 갈래에서 실명을 보지 않아 `blind`가 없다. */
export type HideItemInput = Omit<HideInput, 'blind'>

/** move 은신 유지 성공률 입력. 클래스 무관(자격 판정은 `isStealthMover`). */
export type MoveStealthChanceInput = Omit<HideInput, 'class'>

/** move 은신 분기 입력. */
export interface MoveStealthInput extends HideInput {
  readonly hidden: boolean
}

/**
 * move 은신 분기 결과.
 * - `not-hidden`: 숨어 있지 않음 — 굴림 없음.
 * - `kept`: 굴림 통과 — 은신 유지.
 * - `lost-roll`: 굴림 실패 — 은신 해제 + 본인 실패 문구.
 * - `lost-ineligible`: 자격 없는 숨은 이동자 — 굴림 없이 조용히 해제.
 */
export type MoveStealthOutcome = 'not-hidden' | 'kept' | 'lost-roll' | 'lost-ineligible'

/** C 정수 나눗셈 `(level + 3) / 4`. */
function levelQuarter(level: number): number {
  return Math.trunc((level + 3) / 4)
}

function applyBlindCap(chance: number, blind: boolean): number {
  return blind ? Math.min(chance, BLIND_CHANCE_CAP) : chance
}

/** hide 성공률(command5.c:767-780). 실명 상한은 클래스 식 뒤에 적용한다(D7). */
export function hideChance(input: HideInput): number {
  const l4 = levelQuarter(input.level)
  const b = input.dexBonus
  const cls = input.class
  const chance =
    cls === STEALTH_CLASS.THIEF || cls === STEALTH_CLASS.ASSASSIN || cls >= STEALTH_CLASS.CARETAKER
      ? Math.min(HIDE_CHANCE_CAP, 5 + 6 * l4 + 3 * b)
      : cls === STEALTH_CLASS.RANGER
        ? 5 + 10 * l4 + 3 * b
        : Math.min(HIDE_CHANCE_CAP, 5 + 2 * l4 + 3 * b)
  return applyBlindCap(chance, input.blind)
}

/** 굴림 `n`(1~100)으로 hide 성공 여부를 판정한다 — `n <= chance`면 성공. */
export function hideSucceeds(input: HideInput, n: number): boolean {
  return n <= hideChance(input)
}

/** 물건 숨기기 성공률(command5.c:811-819). 자기 은신과 달리 CARETAKER 이상도 그 밖의 식이다. */
export function hideItemChance(input: HideItemInput): number {
  const l4 = levelQuarter(input.level)
  const b = input.dexBonus
  const cls = input.class
  if (cls === STEALTH_CLASS.THIEF || cls === STEALTH_CLASS.ASSASSIN)
    return Math.min(HIDE_CHANCE_CAP, 10 + 5 * l4 + 5 * b)
  if (cls === STEALTH_CLASS.RANGER) return 5 + 9 * l4 + 3 * b
  return Math.min(HIDE_CHANCE_CAP, 5 + 3 * l4 + 3 * b)
}

/** 굴림 `n`(1~100)으로 물건 숨기기 성공 여부를 판정한다 — `n <= chance`면 성공. */
export function hideItemSucceeds(input: HideItemInput, n: number): boolean {
  return n <= hideItemChance(input)
}

/** hide 대기 간격(초) — THIEF·ASSASSIN·RANGER 5, 그 밖 15(command5.c:761-763). */
export function hideWaitInterval(cls: number): number {
  return cls === STEALTH_CLASS.THIEF ||
    cls === STEALTH_CLASS.ASSASSIN ||
    cls === STEALTH_CLASS.RANGER
    ? FAST_HIDE_WAIT_SEC
    : SLOW_HIDE_WAIT_SEC
}

/** move 은신 유지 성공률(command2.c:470-473) — `MIN(85, …)` 뒤 실명 `MIN(20, …)`. */
export function moveStealthChance(input: MoveStealthChanceInput): number {
  const chance = Math.min(
    MOVE_STEALTH_CHANCE_CAP,
    5 + 6 * levelQuarter(input.level) + 3 * input.dexBonus,
  )
  return applyBlindCap(chance, input.blind)
}

/** move 은신 굴림 자격 — ASSASSIN·THIEF·class > INVINCIBLE(command2.c:467). INVINCIBLE·RANGER는 제외. */
export function isStealthMover(cls: number): boolean {
  return (
    cls === STEALTH_CLASS.ASSASSIN || cls === STEALTH_CLASS.THIEF || cls > STEALTH_CLASS.INVINCIBLE
  )
}

/** 굴림 `n`으로 move 은신 분기 결과를 판정한다. 자격·은신 여부와 무관하게 `n`을 받지만 필요할 때만 읽는다. */
export function moveStealthOutcome(input: MoveStealthInput, n: number): MoveStealthOutcome {
  return resolveMoveStealth(input, () => n)
}

/**
 * move 은신 분기를 판정한다. 비은신·자격 없음이면 `roll`을 부르지 않고, 자격이 있으면 정확히 1회 부른다.
 */
export function resolveMoveStealth(input: MoveStealthInput, roll: StealthRng): MoveStealthOutcome {
  if (!input.hidden) return 'not-hidden'
  if (!isStealthMover(input.class)) return 'lost-ineligible'
  return roll() > moveStealthChance(input) ? 'lost-roll' : 'kept'
}
