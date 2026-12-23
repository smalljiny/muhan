import { z } from 'zod'
import { CHARACTER_NAME_MAX, correlationIdFieldSchema } from './payloads.js'

/**
 * 초대 명령 와이어(private-house-invite 스펙 §3.4). 원본: command12.c:337-428.
 *
 * 빈 target은 명단 보기다. 금지 문자는 여기서 막지 않고 서버가 원본 문구로 거부한다.
 */
export const houseInviteCommandSchema = z.strictObject({
  type: z.literal('house:invite'),
  target: z.string().max(CHARACTER_NAME_MAX),
  id: correlationIdFieldSchema,
})

/** clientCommandSchema에 펼치는 묶음. 튜플이라 판별 유니온의 타입 추론이 유지된다. */
export const HOUSE_COMMAND_SCHEMAS = [houseInviteCommandSchema] as const
