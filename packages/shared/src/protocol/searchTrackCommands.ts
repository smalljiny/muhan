import { z } from 'zod'
import { correlationIdFieldSchema } from './payloads.js'

/**
 * 검색·추적 명령(`world:search`·`world:track`, search-track-skills 스펙 §3.2). commands.ts가 상한에 가까워
 * 따로 두고 clientCommandSchema에는 union 등록만 더한다(giveCommands.ts 선례). 원본은 command5.c
 * search(:549-641)·command4.c track(:881-930)이다.
 *
 * - 두 명령 모두 인자가 없다(world:hide 선례). 대기 간격·직업·실명·확률 판정은 전부 서버가 맡는다.
 * - id는 상관 키(선택)다. 결과는 상관 키 없는 상태 이벤트(world:searched·world:tracked)로 오고, 굴림 전
 *   거부(대기·직업·실명)만 error{rule_rejected, 원문}이 이 id를 correlationId로 반향한다.
 */

export const worldSearchCommandSchema = z.strictObject({
  type: z.literal('world:search'),
  id: correlationIdFieldSchema,
})

export const worldTrackCommandSchema = z.strictObject({
  type: z.literal('world:track'),
  id: correlationIdFieldSchema,
})

export type WorldSearchCommand = z.infer<typeof worldSearchCommandSchema>
export type WorldTrackCommand = z.infer<typeof worldTrackCommandSchema>
