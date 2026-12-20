import { z } from 'zod'
import { CHARACTER_NAME_MAX, CHAT_TARGET_MAX, CHAT_TEXT_MAX } from './payloads.js'

/**
 * 채팅 명령 와이어(chat-channels-and-tell 스펙 D15). commands.ts가 800줄 상한에 가까워 accountCommands.ts
 * 선례대로 따로 두고 clientCommandSchema에는 variant 이름만 나열해 등록한다.
 *
 * - `chat:message` — 방 채팅(말·외침·표현). 채널로 발화 대상 범위를 지목한다.
 * - `chat:emote` — 감정표현 별칭과 선택적 대상·부가 텍스트.
 * - `chat:global` — 전역 채널(잡담·환호). 게이트·비용·응답이 있어 방 채팅과 명령을 나눈다(D1).
 * - `chat:tell`·`chat:reply` — 개인 채널(이야기·대답).
 * - `chat:ignore` — 접속 단위 개인 거부 목록(듣기거부). target을 생략하면 목록 조회다.
 */

/**
 * 감정표현 별칭(emote)의 상한 — 인바운드 chat:emote 전용이라 아웃바운드와 공유하지 않고 여기 둔다.
 * text·target 상한은 아웃바운드 chat:said와 공유하므로 payloads.ts(CHAT_TEXT_MAX·CHAT_TARGET_MAX)에
 * 단일 출처를 둔다. 프레임 상한(MAX_FRAME_BYTES)은 프레임 전체만 막으므로 전파 대상 필드는 필드 단위
 * 상한을 둔다(DoS 방어 floor).
 */
export const CHAT_EMOTE_MAX = 64

// 전파 대상 본문·대상 이름 — 필드 단위 상한을 한 곳에 둔다(zod 스키마는 불변이라 공유해도 된다).
const chatText = z.string().min(1).max(CHAT_TEXT_MAX)
const characterName = z.string().min(1).max(CHARACTER_NAME_MAX)

// 자유채팅 — 채널로 발화 대상 범위를 지목한다. text는 발화 내용. id는 상관 키.
// 잡담(broadcast)은 chat:global로 옮겼다 — 옛 경로를 남기면 게이트 없는 우회로가 된다(D1). pose는 표현이다.
// text는 freeTextPayloadSchema를 spread하지 않고 직접 선언한다 — 채널 전파 대상이라 CHAT_TEXT_MAX
// 상한을 둬야 하는데, spread한 building block의 text는 상한이 없다(debug:echo는 fan-out이 아니라 상한 없이 유지).
export const chatMessageCommandSchema = z.strictObject({
  type: z.literal('chat:message'),
  channel: z.enum(['say', 'yell', 'pose']),
  text: chatText,
  id: z.string().optional(),
})

// 감정표현 — emote 별칭(값 검증은 E7 — Open Q4). target은 대상 캐릭터(선택). text는 선택적 부가 텍스트.
// freeTextPayloadSchema.shape를 spread하지 않는다 — 그 shape의 text는 필수라 "선택적 부가 text"
// 의도와 충돌한다. 따라서 text를 optional로 직접 선언한다. 세 자유 텍스트 필드에 상한을 둔다(전파 대상).
export const chatEmoteCommandSchema = z.strictObject({
  type: z.literal('chat:emote'),
  emote: z.string().min(1).max(CHAT_EMOTE_MAX),
  target: z.string().min(1).max(CHAT_TARGET_MAX).optional(),
  text: chatText.optional(),
  id: z.string().optional(),
})

// 전역 채널 — 잡담(broadcast)·환호(cheer). 레벨·침묵·HP 비용 판정은 서버가 한다(D1·D2).
export const chatGlobalCommandSchema = z.strictObject({
  type: z.literal('chat:global'),
  channel: z.enum(['broadcast', 'cheer']),
  text: chatText,
  id: z.string().optional(),
})

// 이야기 — target은 대상 캐릭터 이름(캐릭터 이름 상한), text는 전할 말.
export const chatTellCommandSchema = z.strictObject({
  type: z.literal('chat:tell'),
  target: characterName,
  text: chatText,
  id: z.string().optional(),
})

// 대답 — 마지막으로 이야기를 보낸 상대에게 답한다. 상대는 서버가 연결 단위로 기억한다.
export const chatReplyCommandSchema = z.strictObject({
  type: z.literal('chat:reply'),
  text: chatText,
  id: z.string().optional(),
})

// 듣기거부 — target이 있으면 거부 목록에서 토글하고, 생략하면 목록을 조회한다.
export const chatIgnoreCommandSchema = z.strictObject({
  type: z.literal('chat:ignore'),
  target: characterName.optional(),
  id: z.string().optional(),
})
