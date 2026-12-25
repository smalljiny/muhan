import { z } from 'zod'
import { CHARACTER_NAME_MAX, CHAT_TEXT_MAX, correlationIdFieldSchema } from './payloads.js'

/**
 * 결혼·이혼·사랑말 명령 와이어(marriage-commands 스펙 §3.5). commands.ts가 상한에 가까워 따로 두고
 * clientCommandSchema에는 묶음 튜플을 펼쳐 등록한다(D12).
 * 원본: 결혼 command11.c:1112-1228, 사랑말 :1235-1274, 이혼 :1279-1339.
 *
 * 판정과 본문 정규화는 서버가 맡는다. id는 상관 키이고 거부 error만 correlationId로 반향한다.
 */

// 빈 대상을 받는다 — 결혼식장·나이·취소·기혼(:1129-1146)이 인자 없음(:1148)보다 먼저다.
export const marriageMarryCommandSchema = z.strictObject({
  type: z.literal('marriage:marry'),
  target: z.string().max(CHARACTER_NAME_MAX),
  id: correlationIdFieldSchema,
})

export const marriageDivorceCommandSchema = z.strictObject({
  type: z.literal('marriage:divorce'),
  id: correlationIdFieldSchema,
})

// 빈 본문을 받는다 — 미혼(:1246)·배우자 부재(:1253)가 빈 본문(:1260)보다 먼저다.
export const marriageSayCommandSchema = z.strictObject({
  type: z.literal('marriage:say'),
  text: z.string().max(CHAT_TEXT_MAX),
  id: correlationIdFieldSchema,
})

/** clientCommandSchema에 펼치는 묶음. 튜플이라 판별 유니온의 타입 추론이 유지된다. */
export const MARRIAGE_COMMAND_SCHEMAS = [
  marriageMarryCommandSchema,
  marriageDivorceCommandSchema,
  marriageSayCommandSchema,
] as const
