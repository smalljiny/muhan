import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import {
  MAILBOX_READ_LIMIT,
  MAIL_MAX_LINES,
  MAIL_RECIPIENT_MAX,
  mailLineSchema,
  mailRecipientSchema,
} from './mailCommands.js'
import { commandIdSchema } from './payloads.js'

/**
 * 우편 이벤트(post-office-mail 스펙 §3.2·D3·D5). 모두 상태 이벤트라 correlationId를 받지
 * 않는다(strict). 문구는 클라이언트가 `MAIL_TEXT`로 그린다.
 *
 * - `mail:composing` — 쓰기 허락. 서버가 찾은 저장 이름을 싣고 composer를 시작시킨다.
 * - `mail:sent`·`mail:deleted` — 보냄·지움.
 * - `mail:letters` — 받은 편지 목록(1~40통, 보낸 시각 오름차순).
 * - `mail:waiting` — 접속 때 편지 알림(`player.c:251-253`).
 */

/**
 * 편지 한 통의 표시 뷰 — 편지 id, 보낸이 이름(이름 금지 문자 없음), 보낸 시각(epoch ms), 본문 1~40줄.
 *
 * `id`는 저장된 편지의 id(ObjectId hex 24자)다. 클라이언트가 `mail:delete`에 그대로 돌려보내므로 명령 쪽과 같은
 * 규칙(1~64자)을 쓴다.
 */
export const mailLetterViewSchema = z.strictObject({
  id: commandIdSchema,
  sender: z
    .string()
    .min(1)
    .max(MAIL_RECIPIENT_MAX)
    .refine((name) => !containsForbiddenNameChars(name), '이름에 금지 문자가 있다'),
  sentAt: z.int().min(0),
  lines: z.array(mailLineSchema).min(1).max(MAIL_MAX_LINES),
})
export type MailLetterView = z.infer<typeof mailLetterViewSchema>

export const mailComposingEventSchema = z.strictObject({
  type: z.literal('mail:composing'),
  recipient: mailRecipientSchema,
})

export const mailSentEventSchema = z.strictObject({ type: z.literal('mail:sent') })

export const mailLettersEventSchema = z.strictObject({
  type: z.literal('mail:letters'),
  letters: z.array(mailLetterViewSchema).min(1).max(MAILBOX_READ_LIMIT),
})

export const mailDeletedEventSchema = z.strictObject({ type: z.literal('mail:deleted') })

export const mailWaitingEventSchema = z.strictObject({ type: z.literal('mail:waiting') })

/** 서버 이벤트 union에 펼쳐 넣는 우편 이벤트 묶음 — 쓰기 허락·보냄·편지 목록·지움·편지 알림. */
export const MAIL_EVENT_SCHEMAS = [
  mailComposingEventSchema,
  mailSentEventSchema,
  mailLettersEventSchema,
  mailDeletedEventSchema,
  mailWaitingEventSchema,
] as const
