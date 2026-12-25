import { INVINCIBLE, SUB_DM } from '../combat/constants.js'

/**
 * chat/globalChatCost — 잡담·환호 체력 비용 곡선(스펙 §1.1.1 잡담·환호 5·6, D3).
 *
 * 원본 `broadsend`·`broadsend2`(command4.c:501-504·535-541)를 그대로 옮긴다. 직전 전역 발화 뒤 지난 시간 `t`가
 * 0~30이면 `dc_table[t]`, 그 밖(음수·31 이상)이면 2다. 무적·운영진(INVINCIBLE ≤ class < SUB_DM)은
 * `비용 × level / 60`(정수 나눗셈)을 더한다. SUB_DM 이상의 면제(차감·목숨 판정 생략)는 호출자가 판정한다.
 */

/** 원본 `dc_table[31]`(command4.c:501-504) — 직전 전역 발화 뒤 지난 초별 비용. */
export const DC_TABLE: readonly number[] = [
  60, 57, 54, 51, 48, 45, 42, 40, 38, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8, 7,
  6, 5, 4, 3, 2, 2,
]

/** 범위 밖 시간의 비용(command4.c:537). */
const OUT_OF_RANGE_COST = 2

export interface GlobalChatCostInput {
  /** 직전 전역 발화 뒤 지난 시간(정수 틱). 기록이 없으면 호출자가 31을 넘긴다. */
  readonly secondsSinceLast: number
  readonly level: number
  readonly classId: number
}

/** 잡담·환호 한 번의 체력 비용을 계산한다. 순수 함수다. */
export function globalChatCost({
  secondsSinceLast: t,
  level,
  classId,
}: GlobalChatCostInput): number {
  const base =
    t < 0 || t >= DC_TABLE.length ? OUT_OF_RANGE_COST : (DC_TABLE[t] ?? OUT_OF_RANGE_COST)
  if (classId >= INVINCIBLE && classId < SUB_DM) return base + Math.floor((base * level) / 60)
  return base
}
