import type { CombatRng } from '../combat/dice.js'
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

/**
 * spell_fail — 클래스별 시전 성공/실패 굴림(magic8.c:791-897 byte 기준).
 *
 * ## 굴림 vs 호출 조건의 분리(A6 §3)
 * 두 개념을 별도 함수로 나눈다:
 *   - spellFail/spellFailChance = chance 테이블. 8클래스(MAGE·CLERIC **포함**)의 chance 공식을 보유하고
 *     굴림한다. 이 테이블은 fixture로 고정된다.
 *   - rollsSpellFail = 전사계 6클래스 집합 predicate. 단, 오라클의 호출 조건은 주문 fn마다 다르다 —
 *     offensive_spell(magic1.c:1089)은 클래스 무관 호출, mend(SMENDW)는 BARBARIAN/FIGHTER/ASSASSIN만,
 *     vigor는 class 게이트가 먼저 막아 CAST에서 도달하지 않는다. 그래서 이 predicate는 범용 호출 조건이 아니다.
 * 공격 주문 공통 코어(castOffensiveAt — 마나 소비 뒤·데미지 핸들러 앞)와 몬스터 SMENDW self-heal(crtSpell)이
 * spellFail을 직접 호출한다. offensive 데미지 함수(offensiveSpell) 안에는 굴림이 없다.
 */

/**
 * 클래스별 `chance = base*mult + add` 계수 테이블(magic8.c switch의 데이터화). base = L4 + bonus[int].
 * 값 변화는 (배수, 가산항)뿐이라 테이블이 자연스럽다 — MAGE/CLERIC/BARBARIAN 등 6클래스는 배수 5,
 * RANGER만 4, THIEF만 6. 미등록 클래스는 magic8.c `default: return 0`(무조건 성공). 골든 fixture의
 * oracleChance는 이와 독립하게 리터럴 switch로 옮겨 적으므로(구조가 다름) anti-tautology 교차검증이 강화된다.
 */
const CHANCE_COEFFS: ReadonlyMap<number, readonly [mult: number, add: number]> = new Map([
  [ASSASSIN, [5, 30]],
  [BARBARIAN, [5, 0]],
  [CLERIC, [5, 65]],
  [FIGHTER, [5, 10]],
  [MAGE, [5, 75]],
  [PALADIN, [5, 50]],
  [RANGER, [4, 56]], // 유일한 *4 배수
  [THIEF, [6, 22]], // 유일한 *6 배수
])

/**
 * 클래스별 chance를 계산한다. base = L4 + bonus[intelligence].
 *   L4 = (level+3)/4 (C 정수 나눗셈 = Math.trunc), bonus[intelligence] = intBonus(사전 계산).
 *
 * 반환 null은 magic8.c의 `default: return 0` — 무조건 성공하는 클래스를 뜻한다(포트는 굴림도 소비하지
 * 않는다 — spellFail 주석 참조).
 * chance=0(모든 n에서 실패)과 구분하려 sentinel로 null을 쓴다.
 *
 * chance에 **cap 없음** — 고레벨·고지능은 chance>100이 되어 어떤 n(1~100)에서도 실패하지 않는다.
 */
export function spellFailChance(cls: number, level: number, intBonus: number): number | null {
  const coeffs = CHANCE_COEFFS.get(cls)
  if (coeffs === undefined) return null // magic8.c default: return 0(BARD·MONK 등 주석 처리 포함).
  const base = Math.trunc((level + 3) / 4) + intBonus // L4 + bonus[intelligence]
  return base * coeffs[0] + coeffs[1]
}

/**
 * spell_fail 굴림 — true=실패, false=성공. `n = rng(1,100)`을 굴려 `n > chance`면 실패한다.
 *
 * default 클래스(chance=null)는 굴림 없이 무조건 성공(false)한다. 오라클은 magic8.c:800에서 `n = mrand(1,100)`을
 * 먼저 굴린 뒤 switch default에서 return 0 한다 — 포트는 기존 fixture 계약을 유지해 굴림을 소비하지 않는다
 * (known-divergence, 오라클 난수열 재현은 목표가 아니다).
 */
export function spellFail(cls: number, level: number, intBonus: number, rng: CombatRng): boolean {
  const chance = spellFailChance(cls, level, intBonus)
  if (chance === null) return false // 무조건 성공(굴림 없음).
  const n = rng(1, 100)
  return n > chance // cap 없음 — chance>100이면 n<=100이라 항상 성공.
}

/** 전사계 6클래스 — rollsSpellFail 집합. 오라클 호출 조건은 주문 fn마다 달라 이 집합이 곧 호출 조건은 아니다. */
const WARRIOR_CLASSES: ReadonlySet<number> = new Set([
  FIGHTER,
  BARBARIAN,
  RANGER,
  PALADIN,
  ASSASSIN,
  THIEF,
])

/**
 * 전사계 6클래스 집합 predicate(A6 §3).
 *
 * offensive_spell은 클래스 무관하게 spell_fail을 부르므로(magic1.c:1089) 공격 주문 코어(castOffensiveAt)는 이
 * predicate를 쓰지 않는다. 주문 fn별 호출 조건이 필요한 후속 경로(#86 아이템 delivery 등)를 위해 남겨 둔다.
 */
export function rollsSpellFail(cls: number): boolean {
  return WARRIOR_CLASSES.has(cls)
}
