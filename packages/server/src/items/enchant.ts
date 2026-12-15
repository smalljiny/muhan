import type { ObjectProperties } from 'shared'
import { F_SET } from '../world/hexFlags.js'
import { OENCHA } from './flags.js'

/**
 * rand_enchant — 오라클 object.c `rand_enchant`의 인챈트 확률표를 rng 주입으로 재현한다.
 * `randEnchant`는 굴림 결과(변화량)를 내고, 적용은 `applyRandEnchant`가 한다. 호출 시점은
 * 템플릿에서 새 아이템을 만들 때다(`items/carryRoll.ts`).
 *
 * 오라클 계약: `m = mrand(1,100)` 포함 구간 [1,100].
 *   m>98 → {99,100}  → adjustment 3, pdice += 3   (2%)
 *   m>90 → {91..98}  → adjustment 2, pdice += 2   (8%)
 *   m>50 → {51..90}  → adjustment 1, pdice += 1   (40%)
 *   m≤50 → {1..50}   → 무변화                       (50%)
 *   합 = 2 + 8 + 40 + 50 = 100%.
 *
 * ⚠️ 스펙 §2/a8 문서의 "+3 3%"는 off-by-one 옮겨 적기 오차(합 101%)다. 포팅 원칙(동작 충실)에
 *    따라 오라클 실값 `m>98` = 2%를 구현한다. 3%로 "정정"하지 않는다.
 */

/** 오라클 rand_enchant 분기 임계 (mrand(1,100) 초과 비교 기준). */
const THRESHOLD_PLUS3 = 98 // m>98 → {99,100} → +3
const THRESHOLD_PLUS2 = 90 // m>90 → {91..98} → +2
const THRESHOLD_PLUS1 = 50 // m>50 → {51..90} → +1

/**
 * randEnchant 결과 — 순수 delta.
 *
 * - `enchanted`: 인챈트 발생 여부 (draw>50).
 * - `adjustment`: 오라클 adjustment (0/1/2/3). enchant 분기에서만 세팅.
 * - `pdiceDelta`: pdice 증가분 = adjustment. 무변화면 0.
 *
 * 오라클 후처리 `pdice = MAX(pdice, adjustment)`를 포함한 적용은 `applyRandEnchant`가 한다.
 */
export interface EnchantResult {
  readonly enchanted: boolean
  readonly adjustment: number
  readonly pdiceDelta: number
}

/**
 * 인챈트 확률 굴림. `rng(min,max)`는 포함 구간 [min,max] 정수를 낸다
 * (shared `nextIntInRange` + `makeSeededRng` 조합). 전역 난수를 직접 호출하지 않아
 * 시드 주입으로 재현 가능하다.
 *
 * @param rng 포함 구간 정수 생성기 `(min,max)=>number`.
 * @returns EnchantResult 굴림 결과. 적용은 `applyRandEnchant`가 한다.
 */
export function randEnchant(rng: (min: number, max: number) => number): EnchantResult {
  const draw = rng(1, 100)
  if (draw > THRESHOLD_PLUS3) return { enchanted: true, adjustment: 3, pdiceDelta: 3 }
  if (draw > THRESHOLD_PLUS2) return { enchanted: true, adjustment: 2, pdiceDelta: 2 }
  if (draw > THRESHOLD_PLUS1) return { enchanted: true, adjustment: 1, pdiceDelta: 1 }
  return { enchanted: false, adjustment: 0, pdiceDelta: 0 }
}

/** 인챈트 적용 대상 속성 — 오라클 rand_enchant가 읽고 쓰는 세 필드. */
type EnchantTarget = Pick<ObjectProperties, 'flags' | 'adjustment' | 'pdice'>

/**
 * 오라클 `rand_enchant` 적용 — `randEnchant(rng)`를 한 번 굴려 결과를 속성에 반영한 새 객체를 낸다.
 *
 * 걸리면 OENCHA를 켜고 adjustment를 대입(더하지 않음), pdice에 변화량을 더한다. 발동 여부와
 * 무관하게 마지막에 `pdice = MAX(pdice, adjustment)`를 적용한다. 다른 필드는 그대로 옮기고
 * 입력은 바꾸지 않는다.
 *
 * @param props 적용할 속성(flags·adjustment·pdice를 포함하는 임의 형태).
 * @param rng 포함 구간 정수 생성기 `(min,max)=>number`. `(1,100)`으로 한 번 부른다.
 */
export function applyRandEnchant<T extends EnchantTarget>(
  props: T,
  rng: (min: number, max: number) => number,
): T {
  const result = randEnchant(rng)
  const flags = result.enchanted ? F_SET(props.flags, OENCHA) : props.flags
  const adjustment = result.enchanted ? result.adjustment : props.adjustment
  const pdice = props.pdice + result.pdiceDelta
  return { ...props, flags, adjustment, pdice: Math.max(pdice, adjustment) }
}
