import type { HpBarTier } from 'shared'

/** 체력 막대 칸 수 상한 — 원본 막대 폭 15칸(creature.c:906). */
const HP_BAR_CELLS_MAX = 15

/** 체력 막대 판정 결과 — 칸 수(0~15)와 색 단계. 클라이언트가 그린다. */
export type HpBar = {
  readonly cells: number
  readonly tier: HpBarTier
}

/**
 * 원본 `display_status`(creature.c:897-930)의 칸 수·색 단계를 스펙 §3.3 식으로 계산한다.
 *
 * - `st = hpcur > 0 && hpmax > 0 ? hpcur / hpmax × 15 : 0`. 원본 `(float)` 캐스트는 흉내 내지 않고
 *   배정밀도로 계산한다(계획 P3 — 원본 빌드의 FPU 평가 방식을 정할 수 없다).
 * - 칸 수는 원본 `for(tes=0; tes<st; tes++)`가 실수 `st`를 넘을 때까지 돌므로 올림이며 0~15로 자른다.
 * - 색은 자르기 전 `st`로 고른다(원본도 색을 고른 뒤 `st > 15`를 15로 바꾼다).
 */
export function computeHpBar(hpcur: number, hpmax: number): HpBar {
  const st = hpcur > 0 && hpmax > 0 ? (hpcur / hpmax) * HP_BAR_CELLS_MAX : 0
  const cells = Math.min(Math.max(Math.ceil(st), 0), HP_BAR_CELLS_MAX)
  return { cells, tier: tierOf(st) }
}

// 색 단계 경계 — 원본 if 사슬(creature.c:906-916) 순서 그대로다.
function tierOf(st: number): HpBarTier {
  if (st > 12) return 'cyan'
  if (st > 10) return 'green'
  if (st > 7) return 'yellow'
  if (st > 4) return 'magenta'
  return 'red'
}
