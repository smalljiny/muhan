import { z } from 'zod'
import { containsForbiddenNameChars } from './chatText.js'
import { containsForbiddenChatChars } from './chatText.js'
import { familyNewsLineSchema } from './familyCommands.js'
import { familyNameSchema } from './familyText.js'
import { FAMILY_NEWS_MAX_LINES } from './familyText.js'
import { CHARACTER_NAME_MAX } from './payloads.js'
import { CHAT_TEXT_MAX } from './payloads.js'

/**
 * 패거리 이벤트 와이어(family-guild-membership 스펙 §3.6). 모두 상태 이벤트라 correlationId를
 * 받지 않는다(strict). 문구는 클라이언트가 `FAMILY_TEXT`로 그린다.
 *
 * - `family:composing` — 가입·탈퇴 대화 허락. step이 composer 패거리 갈래의 단계를 고른다.
 * - `family:result` — 본인 명령 결과.
 * - `family:notice` — 본인 명령 결과가 아닌 통지(두목에게 온 신청, 신청자에게 온 허가, 추방).
 * - `family:listing` — 조회 결과(패거리누구·패거리원·모든패거리).
 *
 * 전 서버 가입·탈퇴 공지는 `chat:notice`의 familyJoined·familyLeft다.
 */

// 캐릭터 표시 이름 규칙은 chatEvents.ts의 비공개 스키마와 같은 판정이다.
const nameSchema = z
  .string()
  .min(1)
  .max(CHARACTER_NAME_MAX)
  .refine((name) => !containsForbiddenNameChars(name), '이름에 금지 문자가 있다')

const goldSchema = z.int().min(0)

/** 소속 상태 — 허가를 받은 패거리원 또는 허가를 기다리는 신청자. */
const statusSchema = z.enum(['member', 'applicant'])

/** 패거리와 두목 이름 한 줄. 두목이 null이면 해체된 패거리다. */
const familyEntrySchema = z.strictObject({ name: familyNameSchema, boss: nameSchema.nullable() })

/** 가입 대화의 패거리 한 줄 — 클라이언트가 두목 접속 여부로 J5를 판정한다. */
const joinEntrySchema = familyEntrySchema.extend({ bossOnline: z.boolean() })
export type FamilyJoinEntry = z.infer<typeof joinEntrySchema>

export const familyComposingEventSchema = z.discriminatedUnion('step', [
  z.strictObject({
    type: z.literal('family:composing'),
    step: z.literal('join'),
    families: z.array(joinEntrySchema),
  }),
  z.strictObject({ type: z.literal('family:composing'), step: z.literal('leave') }),
  // 공지 줄 입력 시작 — post.c:313-323
  z.strictObject({ type: z.literal('family:composing'), step: z.literal('news') }),
])

const resultSchema = z.discriminatedUnion('kind', [
  // 신청함 — command11.c:578-579
  z.strictObject({ kind: z.literal('applied'), family: familyNameSchema }),
  // 신청 취소 — command11.c:686
  z.strictObject({ kind: z.literal('applicationCancelled') }),
  // 두목이 허가함 — command11.c:640-641
  z.strictObject({ kind: z.literal('approved'), name: nameSchema }),
  // 탈퇴함, gold는 탈퇴비를 낸 뒤 소지금 — command11.c:715·719
  z.strictObject({ kind: z.literal('left'), gold: goldSchema }),
  // 두목이 추방함 — command12.c:197·221
  z.strictObject({ kind: z.literal('expelled'), name: nameSchema }),
  // 공지를 남김 — post.c:364
  z.strictObject({ kind: z.literal('newsWritten') }),
  // 두목이 공지를 지움 — post.c:330
  z.strictObject({ kind: z.literal('newsDeleted') }),
])
export type FamilyResult = z.infer<typeof resultSchema>

export const familyResultEventSchema = z.strictObject({
  type: z.literal('family:result'),
  result: resultSchema,
})

const noticeSchema = z.discriminatedUnion('kind', [
  // 두목에게 — command11.c:576
  z.strictObject({ kind: z.literal('applicationReceived'), name: nameSchema }),
  // 허가받은 신청자에게, gold는 축하금을 받은 뒤 소지금 — command11.c:644-645
  z.strictObject({ kind: z.literal('joinApproved'), gold: goldSchema }),
  // 추방된 사람에게 — command12.c:222
  z.strictObject({ kind: z.literal('expelled') }),
])
export type FamilyNotice = z.infer<typeof noticeSchema>

export const familyNoticeEventSchema = z.strictObject({
  type: z.literal('family:notice'),
  notice: noticeSchema,
})

const viewSchema = z.discriminatedUnion('kind', [
  // 패거리누구(인자 없음) — command11.c:820-843
  z.strictObject({
    kind: z.literal('online'),
    family: familyNameSchema,
    status: statusSchema,
    people: z.array(z.strictObject({ name: nameSchema, applicant: z.boolean() })),
  }),
  // <이름> 패거리누구 — command11.c:807·810
  z.strictObject({
    kind: z.literal('whois'),
    name: nameSchema,
    family: familyNameSchema,
    status: statusSchema,
  }),
  // 패거리원 — command12.c:326-333. class는 원본 class_str 13개(0..12)다.
  z.strictObject({
    kind: z.literal('roster'),
    family: familyNameSchema,
    members: z.array(z.strictObject({ name: nameSchema, class: z.int().min(0).max(12) })),
  }),
  // 모든패거리 — command11.c:858-864
  z.strictObject({ kind: z.literal('all'), families: z.array(familyEntrySchema) }),
])
export type FamilyListingView = z.infer<typeof viewSchema>

export const familyListingEventSchema = z.strictObject({
  type: z.literal('family:listing'),
  view: viewSchema,
})

/** 패거리말 — 화자를 포함한 같은 패거리원 전원. 원본이 이름을 `%s`로 찍어 가리지 않는다(command11.c:764). */
export const familySaidEventSchema = z.strictObject({
  type: z.literal('family:said'),
  speakerCharacterId: z.string().min(1),
  speakerName: nameSchema,
  text: z
    .string()
    .min(1)
    .max(CHAT_TEXT_MAX)
    .refine((text) => !containsForbiddenChatChars(text), '패거리말 본문에 금지 문자가 있다'),
})

/** 공지 전체 — 읽기 결과와 접속 공지. 머리줄은 표시하는 쪽이 그린다. */
export const familyNewsShownEventSchema = z.strictObject({
  type: z.literal('family:newsShown'),
  lines: z.array(familyNewsLineSchema).min(1).max(FAMILY_NEWS_MAX_LINES),
})

/** serverEventSchema가 펼쳐 등록하는 패거리 이벤트 묶음. */
export const FAMILY_EVENT_SCHEMAS = [
  familyComposingEventSchema,
  familyResultEventSchema,
  familyNoticeEventSchema,
  familyListingEventSchema,
  familySaidEventSchema,
  familyNewsShownEventSchema,
] as const
