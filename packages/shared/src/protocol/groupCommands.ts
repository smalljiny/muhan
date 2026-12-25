import { z } from 'zod'
import { CHAT_TEXT_MAX, correlationIdFieldSchema, targetOrdinalPayloadSchema } from './payloads.js'

/**
 * 추종·그룹 명령 와이어(follow-group-commands 스펙 §3.4, v72). commands.ts가 상한에 가까워 따로 두고
 * clientCommandSchema에는 variant 이름만 나열해 등록한다(mailCommands.ts 선례).
 * 원본: 따라 command4.c:626-716, 내보내 :728-805, 그룹 :817-872, 그룹말 command10.c:244-318.
 *
 * - `group:follow` — 같은 방 사람을 따른다. target `나`는 자기 자신이다(command4.c:648).
 * - `group:lose` — target이 없으면 내 대장 떠나기, 있으면 따르는 사람 내보내기.
 * - `group:list` — 그룹원 목록. 인자가 없다.
 * - `group:say` — 그룹말.
 *
 * 이름·서수 형태는 `item:give`와 같은 targetOrdinalPayloadSchema를 쓴다. 관계·침묵·빈 본문 판정과
 * 본문 정규화는 서버가 맡는다. id는 상관 키이고 거부 error만 correlationId로 반향한다.
 */

export const groupFollowCommandSchema = z.strictObject({
  type: z.literal('group:follow'),
  ...targetOrdinalPayloadSchema.shape,
  id: correlationIdFieldSchema,
})

// 서수만 있고 이름이 없는 프레임은 뜻이 없어 거부한다.
export const groupLoseCommandSchema = z
  .strictObject({
    type: z.literal('group:lose'),
    target: targetOrdinalPayloadSchema.shape.target.optional(),
    ordinal: targetOrdinalPayloadSchema.shape.ordinal,
    id: correlationIdFieldSchema,
  })
  .refine((c) => c.ordinal === undefined || c.target !== undefined, {
    path: ['ordinal'],
    message: 'group:lose.ordinal은 target과 함께만 실을 수 있다',
  })

export const groupListCommandSchema = z.strictObject({
  type: z.literal('group:list'),
  id: correlationIdFieldSchema,
})

// 빈 문자열을 받는다 — 그룹 없음(command10.c:267)이 빈 본문(:274)보다 먼저라 서버가 순서대로 판정한다.
export const groupSayCommandSchema = z.strictObject({
  type: z.literal('group:say'),
  text: z.string().max(CHAT_TEXT_MAX),
  id: correlationIdFieldSchema,
})
