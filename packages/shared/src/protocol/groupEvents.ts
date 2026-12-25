import { z } from 'zod'
import { containsForbiddenChatChars, containsForbiddenNameChars } from './chatText.js'
import { CHARACTER_NAME_MAX, CHAT_TEXT_MAX } from './payloads.js'

/**
 * 추종·그룹 이벤트 와이어(follow-group-commands 스펙 §3.4, v72). 모두 상태 이벤트라 correlationId를
 * 받지 않는다(strict). 문구는 클라이언트가 `GROUP_TEXT`로 그린다.
 *
 * - `group:followed` — 따라 결과(본인). 옛 대장을 떠난 것과 새 대장을 따른 것을 함께 싣는다.
 * - `group:lost` — 내보내 결과(본인). role은 잃은 상대가 대장인지 따르던 사람인지다.
 * - `group:members` — 그룹 목록(본인).
 * - `group:said` — 그룹말(화자 포함 수신자 전원).
 * - `group:notice` — 본인 명령 결과가 아닌 통지. 종류는 notice 안의 kind로 가른다(chat:notice 선례).
 *
 * 이름이 null이면 수신자 시점에서 가려진 사람이고 클라이언트가 `누군가`로 그린다. 원본이 `%s`로 찍는
 * 이름(group:followed·leaderLeft·followerLeft·refusing)은 가리지 않는다.
 */

// 캐릭터 표시 이름·본문 규칙은 chatEvents.ts의 비공개 스키마와 같은 판정이다.
const nameSchema = z
  .string()
  .min(1)
  .max(CHARACTER_NAME_MAX)
  .refine((name) => !containsForbiddenNameChars(name), '이름에 금지 문자가 있다')

const textSchema = z
  .string()
  .min(1)
  .max(CHAT_TEXT_MAX)
  .refine((text) => !containsForbiddenChatChars(text), '그룹말 본문에 금지 문자가 있다')

// 두 필드의 null은 가림이 아니라 "없음"이다. 둘 다 없으면 바뀐 것이 없어 뜻이 없다.
export const groupFollowedEventSchema = z
  .strictObject({
    type: z.literal('group:followed'),
    previousLeader: nameSchema.nullable(),
    leader: nameSchema.nullable(),
  })
  .refine((e) => e.previousLeader !== null || e.leader !== null, {
    path: ['leader'],
    message: 'previousLeader·leader 중 하나는 이름이어야 한다',
  })

export const groupLostEventSchema = z.strictObject({
  type: z.literal('group:lost'),
  role: z.enum(['leader', 'follower']),
  name: nameSchema.nullable(),
})

/** 그룹 목록 한 줄 — 표시 이름, 투명 표시(`(*)`), 현재 체력·도력(command4.c:847-857). */
export const groupMemberViewSchema = z.strictObject({
  name: nameSchema.nullable(),
  invisible: z.boolean(),
  hp: z.int(),
  mp: z.int(),
})
export type GroupMemberView = z.infer<typeof groupMemberViewSchema>

export const groupMembersEventSchema = z.strictObject({
  type: z.literal('group:members'),
  leader: groupMemberViewSchema,
  members: z.array(groupMemberViewSchema),
})

export const groupSaidEventSchema = z
  .strictObject({
    type: z.literal('group:said'),
    speakerCharacterId: z.string().min(1).nullable(),
    speakerName: nameSchema.nullable(),
    text: textSchema,
  })
  .refine((e) => (e.speakerCharacterId === null) === (e.speakerName === null), {
    path: ['speakerName'],
    message: 'speakerCharacterId·speakerName은 함께 null이거나 함께 문자열이어야 한다',
  })

const groupNoticeSchema = z.discriminatedUnion('kind', [
  // 새 대장에게 — command4.c:711
  z.strictObject({ kind: z.literal('followStarted'), name: nameSchema.nullable() }),
  // 다른 사람을 따르기 시작해 떠난 옛 대장에게 — command4.c:687
  z.strictObject({ kind: z.literal('followerSwitched'), name: nameSchema.nullable() }),
  // 인자 없는 내보내로 떠난 대장에게 — command4.c:763
  z.strictObject({ kind: z.literal('followerQuit'), name: nameSchema.nullable() }),
  // 두 사람을 뺀 방 사람에게 — command4.c:712-713
  z.strictObject({
    kind: z.literal('followObserved'),
    follower: nameSchema.nullable(),
    leader: nameSchema.nullable(),
  }),
  // 내보내진 사람에게 — command4.c:801
  z.strictObject({ kind: z.literal('expelled'), name: nameSchema.nullable() }),
  // 대장이 접속을 끊어 남은 사람에게 — player.c:286
  z.strictObject({ kind: z.literal('leaderLeft'), name: nameSchema }),
  // 따르던 사람이 접속을 끊은 대장에게 — player.c:312
  z.strictObject({ kind: z.literal('followerLeft'), name: nameSchema }),
  // 듣기를 거부한 그룹원·대장을 그룹말 화자에게 — command10.c:287·305
  z.strictObject({ kind: z.literal('refusing'), name: nameSchema, leader: z.boolean() }),
])
export type GroupNotice = z.infer<typeof groupNoticeSchema>

export const groupNoticeEventSchema = z.strictObject({
  type: z.literal('group:notice'),
  notice: groupNoticeSchema,
})
