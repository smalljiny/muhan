import { z } from 'zod'

/**
 * 체력 막대의 칸 수와 색 단계. 상태 명령의 결과 스키마, 서버의 칸 수 계산, 클라이언트의 막대 글이 함께 쓴다.
 */

/** 체력 막대 칸 수 상한 — 원본 막대 폭 15칸(creature.c:909). */
export const HP_BAR_CELLS_MAX = 15

/** 체력 막대 색 단계 — 원본 display_status의 ANSI 색(creature.c:912-922) 순서대로다. */
export const hpBarTierSchema = z.enum(['cyan', 'green', 'yellow', 'magenta', 'red'])

export type HpBarTier = z.infer<typeof hpBarTierSchema>
