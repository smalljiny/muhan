import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import { legacyChatTextSchema } from './legacyText.js'
import { CHAT_TARGET_MAX, commandIdSchema, correlationIdFieldSchema } from './payloads.js'

/**
 * 우편 명령 와이어(post-office-mail 스펙 §3.2·D3·D4·D7). 원본 위치: 동사 `편지보내기`·`편지삭제`·
 * `편지받기` `global.c:324-326`, 보내기·줄 편집·읽기·지우기 `post.c:28-194`.
 *
 * - `mail:compose` — 보내기 시작. 받는 사람은 선택이다(없으면 서버가 원문으로 거부).
 * - `mail:send` — 보내기 확정. 모은 줄 전체를 한 번에 싣는다(시작과 같은 게이트를 다시 탄다, D4).
 * - `mail:read` — 읽기. 인자가 없다.
 * - `mail:delete` — 지우기. `letterIds`가 있으면 그 편지만, 없으면 모두 지운다. 빈 배열은 형식 오류다.
 *
 * 명령의 `id`는 상관 키이며 편지의 id가 아니다. 편지의 id는 `letterIds`에만 싣는다.
 *
 * 판정 분담: 스키마는 형식(줄 바이트 폭·줄 수·금지 문자·이름 길이)만 본다. 우체국·받는 사람·
 * 우편함 상한은 서버가, 줄 금지 문자 제거와 79바이트 절단은 클라이언트가 맡는다(D3·D7).
 */

/** 받는 사람 우편함 상한 — 보내기 판정 기준(D3). 받는 사람별 차례로 정확히 지킨다. */
export const MAILBOX_MAX_LETTERS = 20
/** 한 보낸이가 한 받는 사람 앞에 쌓아 둘 수 있는 편지 상한 — 한 사람이 우편함을 다 채우지 못하게 한다. */
export const MAIL_PER_SENDER_MAX = 5
/** 읽기 한도 — 보내기 상한의 두 배라 상한이 근사이던 때 넘친 편지도 읽힌다(D3). */
export const MAILBOX_READ_LIMIT = 40
/** 편지 한 통의 최대 줄 수(D3). */
export const MAIL_MAX_LINES = 40
/** 줄 최대 원본 바이트 폭(`post.c:110` strncpy 79). */
export const MAIL_LINE_MAX_BYTES = 79
/** 받는 사람 이름 최대 글자 수 — 채팅 대상 이름 상한(CHAT_TARGET_MAX)과 같은 와이어 상한. */
export const MAIL_RECIPIENT_MAX = CHAT_TARGET_MAX

/** 원문 문구(`post.c`·`player.c`, iconv -f euc-kr). 앞뒤 줄바꿈은 버린다. */
export const MAIL_TEXT = {
  // post.c:40
  notPostOfficeSend: '여기는 우체국이 아닙니다.',
  // post.c:45
  noRecipient: '누구한테 편지를 보내시려구요?',
  // post.c:54
  noSuchUser: '그런 사용자는 없습니다.',
  // post.c:60 — 깨진 바이트(0xE4)는 옮기지 않는다(D10)
  composePrompt: '편지 내용을 입력하십시요. 문장처음에 [.]을 치시면 편지쓰기를 종료합니다.',
  // post.c:60
  composeLineLimit: '각 행은 80자를 넘길 수 없습니다.',
  // post.c:93
  sent: '편지를 보냈습니다.',
  // post.c:144 (post.c:183 같은 문구)
  notPostOffice: '이곳은 우체국이 아닙니다.',
  // post.c:152
  noLetters: '받은 편지가 없습니다.',
  // post.c:189
  deleted: '편지가 삭제되었습니다.',
  // player.c:253
  waiting: '*** 우체국에 편지가 와있습니다.',
  // 포트 문구 — 받는 사람 우편함 상한(D3)
  mailboxFull: '그 사람의 우편함이 가득 찼습니다.',
  // 포트 문구 — 보낸이별 편지 상한(MAIL_PER_SENDER_MAX)
  senderFull: '그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다.',
  // 포트 문구 — 편지 줄 수 상한(D3)
  tooLong: '편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다.',
  // 포트 문구 — 캐릭터별 직렬 레인 가득 참
  busy: '우편 일을 보고 있습니다. 잠시 후 다시 하세요.',
} as const

/** 편지 한 줄 — 빈 줄 허용, 원본 바이트 폭 79 이하, 본문 금지 문자 없음(앞뒤 공백 허용). */
export const mailLineSchema = legacyChatTextSchema(MAIL_LINE_MAX_BYTES, '편지 줄')

/** 받는 사람 이름 — 1~64자, 이름 금지 문자 없음. 존재 여부는 서버가 판정한다. */
export const mailRecipientSchema = z
  .string()
  .min(1)
  .max(MAIL_RECIPIENT_MAX, { abort: true })
  .refine((name) => !containsForbiddenNameChars(name), '받는 사람 이름에 금지 문자가 있다')

export const mailComposeCommandSchema = z.strictObject({
  type: z.literal('mail:compose'),
  recipient: mailRecipientSchema.optional(),
  id: correlationIdFieldSchema,
})

export const mailSendCommandSchema = z.strictObject({
  type: z.literal('mail:send'),
  recipient: mailRecipientSchema,
  lines: z.array(mailLineSchema).max(MAIL_MAX_LINES),
  id: correlationIdFieldSchema,
})

export const mailReadCommandSchema = z.strictObject({
  type: z.literal('mail:read'),
  id: correlationIdFieldSchema,
})

export const mailDeleteCommandSchema = z.strictObject({
  type: z.literal('mail:delete'),
  /** 지울 편지의 id(`mail:letters`가 실은 값). 한 번에 읽는 통수까지 받고, 같은 id가 거듭 와도 된다. */
  letterIds: z.array(commandIdSchema).min(1).max(MAILBOX_READ_LIMIT).optional(),
  id: correlationIdFieldSchema,
})
