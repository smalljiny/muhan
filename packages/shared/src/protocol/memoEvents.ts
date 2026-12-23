import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import { MEMO_READ_LIMIT, MEMO_RECIPIENT_MAX, memoTextSchema } from './memoCommands.js'

/**
 * 메모 이벤트(offline-memo-notes 스펙 §3.2). 둘 다 상태 이벤트라 correlationId를 받지
 * 않는다(strict). 문구는 클라이언트가 `MEMO_TEXT`로 그린다.
 *
 * - `memo:written` — 남김(`command12.c:147`).
 * - `memo:delivered` — 접속 때 받은 메모 목록(1~40건, 남긴 순, `player.c:243-248`).
 */

/** 메모 한 건의 표시 뷰 — 남긴 사람 이름(이름 금지 문자 없음), 남긴 시각(epoch ms), 본문. */
export const memoViewSchema = z.strictObject({
  sender: z
    .string()
    .min(1)
    .max(MEMO_RECIPIENT_MAX)
    .refine((name) => !containsForbiddenNameChars(name), '이름에 금지 문자가 있다'),
  sentAt: z.int().min(0),
  text: memoTextSchema,
})
export type MemoView = z.infer<typeof memoViewSchema>

export const memoWrittenEventSchema = z.strictObject({ type: z.literal('memo:written') })

export const memoDeliveredEventSchema = z.strictObject({
  type: z.literal('memo:delivered'),
  memos: z.array(memoViewSchema).min(1).max(MEMO_READ_LIMIT),
})
