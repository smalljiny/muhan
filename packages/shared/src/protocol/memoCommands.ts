import { z } from 'zod'
import { containsForbiddenChatChars } from './chatText.js'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { mailRecipientSchema } from './mailCommands.js'
import { CHAT_TARGET_MAX, correlationIdFieldSchema } from './payloads.js'

/**
 * 메모 명령 와이어(offline-memo-notes 스펙 §3.2·D2·D5). 원본 위치: `memo`, `command12.c:84-149`.
 *
 * - `memo:write` — 다른 플레이어에게 한 줄 메모를 남긴다.
 *
 * 판정 분담: 스키마는 형식(이름 길이·본문 바이트 폭·금지 문자)만 본다. 받는 사람 존재(W3)·길이(W4)·
 * 빈 본문(W7)·상한은 서버가 이 순서로 판정하므로 빈 본문도 스키마를 통과한다.
 */

/** 줄 최대 원본 바이트 폭 — "이름 본문" 전체와 본문 와이어 상한에 함께 쓴다(`command12.c:111`). */
export const MEMO_LINE_MAX_BYTES = 80
/** 받는 사람당 메모 상한 — 남기기 판정 기준. 받는 사람별 차례로 정확히 지킨다. */
export const MEMO_INBOX_MAX = 20
/** 한 보낸이가 한 받는 사람 앞에 쌓아 둘 수 있는 메모 상한 — 한 사람이 메모함을 다 채우지 못하게 한다. */
export const MEMO_PER_SENDER_MAX = 5
/** 읽기 한도 — 남기기 상한의 두 배라 상한이 근사이던 때 넘친 메모도 전달된다. */
export const MEMO_READ_LIMIT = 40
/** 받는 사람 이름 최대 글자 수 — 채팅 대상 이름 상한과 같은 와이어 상한. */
export const MEMO_RECIPIENT_MAX = CHAT_TARGET_MAX

/** 원문 문구(`command12.c`, iconv -f euc-kr). 줄바꿈은 버리고 끝 공백은 원문대로 둔다. */
export const MEMO_TEXT = {
  // command12.c:96-99 (W1)
  usage: '누구에게 어떤 메모를 남기시려고요?',
  // command12.c:102-107 (W3)
  noSuchUser: '그런 사용자는 없습니다.',
  // command12.c:110-114 (W4)
  tooLong: '메모의 내용이 너무 깁니다.',
  // command12.c:129-133 (W7)
  emptyBody: '무슨 말을 남기시려고요?',
  // command12.c:147 (W10)
  written: '메모를 남겼습니다.',
  // command12.c:135-141 (W8) — {sender}는 남긴 사람 이름 자리, 앞에 ctime이 붙는다
  header: ' 에 [{sender}] 님이 남기신 메모 : ',
  // command12.c:142-145 (W9)
  bodyPrefix: '>>>>> ',
  // 포트 문구 — 받는 사람당 메모 상한
  inboxFull: '그 사람에게 남긴 메모가 너무 많습니다.',
  // 포트 문구 — 보낸이별 메모 상한(MEMO_PER_SENDER_MAX)
  senderFull: '그 사람에게는 메모를 다섯 건까지만 남겨 둘 수 있습니다.',
  // 포트 문구 — 캐릭터별 직렬 레인 가득 참
  busy: '메모를 남기고 있습니다. 잠시 후 다시 하세요.',
  // 포트 문구 — 저장소 오류
  internal: '메모를 처리할 수 없습니다',
} as const

/** 받는 사람 이름 — 우편과 같은 규칙(1~64자, 이름 금지 문자 없음). 존재 여부는 서버가 판정한다. */
const memoRecipientSchema = mailRecipientSchema

/** 메모 본문 — 빈 문자열 허용, 원본 바이트 폭 80 이하, 본문 금지 문자 없음. */
export const memoTextSchema = z
  .string()
  // 코드 포인트 수는 바이트 폭을 넘지 않으므로 큰 입력을 refine 전에 싸게 거른다.
  .max(MEMO_LINE_MAX_BYTES, { abort: true })
  .refine(
    (text) => legacyByteWidth(text) <= MEMO_LINE_MAX_BYTES,
    `메모 본문이 ${MEMO_LINE_MAX_BYTES}바이트를 넘는다`,
  )
  .refine((text) => !containsForbiddenChatChars(text), '메모 본문에 금지 문자가 있다')

export const memoWriteCommandSchema = z.strictObject({
  type: z.literal('memo:write'),
  recipient: memoRecipientSchema,
  text: memoTextSchema,
  id: correlationIdFieldSchema,
})

/** W4 판정 — 이름 폭 + 공백 1 + 본문 폭이 80을 넘으면 true(`command12.c:110-114`). */
export function memoExceedsLimit(recipient: string, text: string): boolean {
  return legacyByteWidth(recipient) + 1 + legacyByteWidth(text) > MEMO_LINE_MAX_BYTES
}
