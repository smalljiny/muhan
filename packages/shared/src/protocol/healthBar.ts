import { z } from 'zod'

/**
 * 체력 막대의 칸 수와 색 단계. 상태 명령의 결과 스키마, 공격한 사람이 받는 다섯 결과 이벤트의 `targetHealth`, 서버의
 * 칸 수 계산, 클라이언트의 막대 글이 함께 쓴다.
 */

/** 체력 막대 칸 수 상한 — 원본 막대 폭 15칸(creature.c:909). */
export const HP_BAR_CELLS_MAX = 15

/** 체력 막대 색 단계 — 원본 display_status의 ANSI 색(creature.c:912-922) 순서대로다. */
export const hpBarTierSchema = z.enum(['cyan', 'green', 'yellow', 'magenta', 'red'])

export type HpBarTier = z.infer<typeof hpBarTierSchema>

/** 공격이 맞은 대상의 남은 체력. 체력 숫자는 싣지 않는다 — 원본도 막대만 그린다. */
export const healthBarSchema = z.strictObject({
  cells: z.int().min(0).max(HP_BAR_CELLS_MAX),
  tier: hpBarTierSchema,
})

export type HealthBar = z.infer<typeof healthBarSchema>

/** 막대는 맞았을 때만 있고, 맞지 않았으면 null이다. 네 이벤트의 refine이 함께 쓴다. */
export const hasBarOnlyWhen = (landed: boolean, targetHealth: HealthBar | null): boolean =>
  landed === (targetHealth !== null)

export const TARGET_HEALTH_MISMATCH = {
  message: '맞았을 때만 targetHealth에 막대가 있다',
  path: ['targetHealth'],
}
