import { z } from 'zod'
import { containsForbiddenChatChars, containsForbiddenNameChars } from './chatText.js'
import { CHARACTER_NAME_MAX, CHAT_TEXT_MAX } from './payloads.js'

/**
 * 결혼 이벤트 와이어(marriage-commands 스펙 §3.5). 모두 상태 이벤트라 correlationId를 받지 않는다(strict).
 * 문구는 클라이언트가 `MARRIAGE_TEXT`로 그린다.
 *
 * - `marriage:result` — 본인 명령(결혼·이혼)의 결과.
 * - `marriage:notice` — 상대의 명령으로 온 통지.
 * - `marriage:said` — 사랑말. 보낸 사람은 sent, 배우자는 received를 받는다. name은 상대의 이름이다.
 *
 * 결과·통지의 종류는 안쪽 kind로 가른다(chat:notice 선례).
 */

// 캐릭터 표시 이름 — chatEvents.ts의 비공개 스키마와 같은 판정이다. 봐 결과의 배우자 이름도 이 스키마를 쓴다.
export const marriageNameSchema = z
  .string()
  .min(1)
  .max(CHARACTER_NAME_MAX)
  .refine((name) => !containsForbiddenNameChars(name), '이름에 금지 문자가 있다')

const textSchema = z
  .string()
  .min(1)
  .max(CHAT_TEXT_MAX)
  .refine((text) => !containsForbiddenChatChars(text), '사랑말 본문에 금지 문자가 있다')

const marriageResultSchema = z.discriminatedUnion('kind', [
  // command11.c:1179
  z.strictObject({ kind: z.literal('proposed'), name: marriageNameSchema }),
  // command11.c:1139·:1290
  z.strictObject({ kind: z.literal('proposalCancelled') }),
  // command11.c:1204
  z.strictObject({ kind: z.literal('accepted'), name: marriageNameSchema }),
  // command11.c:1319
  z.strictObject({ kind: z.literal('divorceRequested') }),
  // command11.c:1299
  z.strictObject({ kind: z.literal('divorceCancelled') }),
  // command11.c:1326
  z.strictObject({ kind: z.literal('divorced'), name: marriageNameSchema }),
  // command11.c:1309 — 배우자 캐릭터가 없어 결혼이 풀린다
  z.strictObject({ kind: z.literal('spouseGone') }),
])
export type MarriageResult = z.infer<typeof marriageResultSchema>

export const marriageResultEventSchema = z.strictObject({
  type: z.literal('marriage:result'),
  result: marriageResultSchema,
})

const marriageNoticeSchema = z.discriminatedUnion('kind', [
  // command11.c:1188-1189
  z.strictObject({ kind: z.literal('proposalReceived'), name: marriageNameSchema }),
  // command11.c:1205-1206
  z.strictObject({ kind: z.literal('proposalAccepted'), name: marriageNameSchema }),
  // command11.c:1321-1322
  z.strictObject({ kind: z.literal('divorceReceived'), name: marriageNameSchema }),
  // command11.c:1327-1328
  z.strictObject({ kind: z.literal('divorceAccepted'), name: marriageNameSchema }),
])
export type MarriageNotice = z.infer<typeof marriageNoticeSchema>

export const marriageNoticeEventSchema = z.strictObject({
  type: z.literal('marriage:notice'),
  notice: marriageNoticeSchema,
})

// name이 null이면 수신자 시점에서 가려진 사람이고 클라이언트가 `누군가`로 그린다(command11.c:1265·:1271의 %M).
export const marriageSaidEventSchema = z.strictObject({
  type: z.literal('marriage:said'),
  direction: z.enum(['sent', 'received']),
  name: marriageNameSchema.nullable(),
  text: textSchema,
})

/** serverEventSchema에 펼치는 묶음. 튜플이라 판별 유니온의 타입 추론이 유지된다. */
export const MARRIAGE_EVENT_SCHEMAS = [
  marriageResultEventSchema,
  marriageNoticeEventSchema,
  marriageSaidEventSchema,
] as const
