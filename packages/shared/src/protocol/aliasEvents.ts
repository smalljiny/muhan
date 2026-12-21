import { z } from 'zod'
import { ALIAS_MAX_COUNT, aliasEntrySchema } from './aliasCommands.js'

/**
 * 줄임말 표 이벤트(command-aliases 스펙 §3.2·D4). 목록·정의·삭제·동기화의 성공 결과는 모두
 * "표가 이렇게 되었다"라 표 전체를 늘 싣는다. 상태 이벤트라 correlationId를 받지 않는다(strict).
 */
export const aliasTableEventSchema = z.strictObject({
  type: z.literal('alias:table'),
  reason: z.enum(['sync', 'list', 'set', 'deleted']),
  entries: z.array(aliasEntrySchema).max(ALIAS_MAX_COUNT),
})
