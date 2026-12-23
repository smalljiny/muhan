import { z } from 'zod'
import { correlationIdFieldSchema, targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 태워·소각 명령(`item:incinerate`, item-burn-appraise 스펙 §3.2). commands.ts가 상한에 가까워 따로 두고
 * clientCommandSchema에는 union 등록만 더한다(giveCommands.ts 선례). 원본은 command2.c burn(:1692-1754)이다.
 *
 * 지목 규칙
 * - 물건(`target`·`ordinal`) — 소지품 이름 접두와 서수. 형태·상한은 기존 지목 필드
 *   (targetOrdinalPayloadSchema: 1..COMMAND_TARGET_MAX자, 서수 1..99·생략 = 1)를 그대로 쓴다.
 * - 전체 지목(`모두`)과 id 지목은 없다 — 원본이 한 번에 물건 하나만 태운다.
 *
 * id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트(item:incinerated)이고 거부만 error가 이 id를
 * correlationId로 반향한다.
 */
export const itemIncinerateCommandSchema = z.strictObject({
  type: z.literal('item:incinerate'),
  ...targetOrdinalPayloadSchema.shape,
  id: correlationIdFieldSchema,
})

export type ItemIncinerateCommand = z.infer<typeof itemIncinerateCommandSchema>
