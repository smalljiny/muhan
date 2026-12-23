import { z } from 'zod'
import { legacyByteWidth } from '../naming/legacyByteWidth.js'
import { containsForbiddenChatChars } from './chatText.js'
import { familyNameSchema } from './familyText.js'
import { FAMILY_NEWS_LINE_MAX_BYTES, FAMILY_NEWS_WRITE_MAX_LINES } from './familyText.js'
import { CHARACTER_NAME_MAX } from './payloads.js'
import { CHAT_TEXT_MAX, correlationIdFieldSchema } from './payloads.js'

/**
 * 패거리 명령 와이어(family-guild-membership 스펙 §3.6). commands.ts가 상한에 가까워 따로 두고
 * clientCommandSchema에는 묶음 배열을 펼쳐 등록한다(D13).
 * 원본: 가입·허가·탈퇴·패거리누구·모든패거리 command11.c:494-865, 추방·패거리원 command12.c:151-336.
 *
 * - `family:joinOpen`·`family:apply` — 가입 대화 시작과 확인한 패거리로 신청.
 * - `family:approve`·`family:expel` — 두목의 가입허가와 추방.
 * - `family:leaveOpen`·`family:leave` — 탈퇴 대화 시작과 확인한 탈퇴.
 * - `family:who` — target이 없으면 접속 중인 내 패거리원, 있으면 그 사람의 소속.
 * - `family:members`·`family:list` — 내 패거리 명부와 전체 패거리 목록.
 *
 * 자격·대상 판정은 서버가 맡는다. id는 상관 키이고 거부 error만 correlationId로 반향한다.
 */

const correlationShape = { id: correlationIdFieldSchema }

// 빈 문자열을 받는다 — 두목 판정(A1·X1)이 대상 없음(A2·X2)보다 먼저라 서버가 순서대로 판정한다.
const bossTargetSchema = z.string().max(CHARACTER_NAME_MAX)

export const familyJoinOpenCommandSchema = z.strictObject({
  type: z.literal('family:joinOpen'),
  ...correlationShape,
})

export const familyApplyCommandSchema = z.strictObject({
  type: z.literal('family:apply'),
  name: familyNameSchema,
  ...correlationShape,
})

export const familyApproveCommandSchema = z.strictObject({
  type: z.literal('family:approve'),
  target: bossTargetSchema,
  ...correlationShape,
})

export const familyLeaveOpenCommandSchema = z.strictObject({
  type: z.literal('family:leaveOpen'),
  ...correlationShape,
})

export const familyLeaveCommandSchema = z.strictObject({
  type: z.literal('family:leave'),
  ...correlationShape,
})

export const familyExpelCommandSchema = z.strictObject({
  type: z.literal('family:expel'),
  target: bossTargetSchema,
  ...correlationShape,
})

export const familyWhoCommandSchema = z.strictObject({
  type: z.literal('family:who'),
  target: z.string().min(1).max(CHARACTER_NAME_MAX).optional(),
  ...correlationShape,
})

export const familyMembersCommandSchema = z.strictObject({
  type: z.literal('family:members'),
  ...correlationShape,
})

export const familyListCommandSchema = z.strictObject({
  type: z.literal('family:list'),
  ...correlationShape,
})

// 빈 본문을 받는다 — 소속(W1)·침묵(W2)이 빈 말(W3)보다 먼저라 서버가 순서대로 판정한다(command11.c:743-758).
export const familySayCommandSchema = z.strictObject({
  type: z.literal('family:say'),
  text: z.string().max(CHAT_TEXT_MAX),
  ...correlationShape,
})

// invalid를 받는다 — 소속(N1)이 잘못된 옵션(N5)보다 먼저다(post.c:299·:333).
export const familyNewsCommandSchema = z.strictObject({
  type: z.literal('family:news'),
  action: z.enum(['read', 'write', 'delete', 'invalid']),
  ...correlationShape,
})

/** 공지 한 줄 — 빈 줄 허용, 원본 바이트 폭 79 이하, 본문 금지 문자 없음(mailLineSchema와 같은 규칙). */
export const familyNewsLineSchema = z
  .string()
  // 코드 포인트 수는 바이트 폭을 넘지 않으므로 큰 입력을 refine 전에 싸게 거른다.
  .max(FAMILY_NEWS_LINE_MAX_BYTES, { abort: true })
  .refine(
    (line) => legacyByteWidth(line) <= FAMILY_NEWS_LINE_MAX_BYTES,
    `공지 줄이 ${FAMILY_NEWS_LINE_MAX_BYTES}바이트를 넘는다`,
  )
  .refine((line) => !containsForbiddenChatChars(line), '공지 줄에 금지 문자가 있다')

/** 공지 쓰기 확정 — 모은 줄을 한 번에 싣는다. 줄이 없어도 보낸다(post.c:362-366). */
export const familyNewsWriteCommandSchema = z.strictObject({
  type: z.literal('family:newsWrite'),
  lines: z.array(familyNewsLineSchema).max(FAMILY_NEWS_WRITE_MAX_LINES),
  ...correlationShape,
})

/** clientCommandSchema가 펼쳐 등록하는 패거리 명령 묶음. */
export const FAMILY_COMMAND_SCHEMAS = [
  familyJoinOpenCommandSchema,
  familyApplyCommandSchema,
  familyApproveCommandSchema,
  familyLeaveOpenCommandSchema,
  familyLeaveCommandSchema,
  familyExpelCommandSchema,
  familyWhoCommandSchema,
  familyMembersCommandSchema,
  familyListCommandSchema,
  familySayCommandSchema,
  familyNewsCommandSchema,
  familyNewsWriteCommandSchema,
] as const
