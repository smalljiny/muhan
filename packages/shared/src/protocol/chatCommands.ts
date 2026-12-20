import { z } from 'zod'
import { CHAT_TARGET_MAX, CHAT_TEXT_MAX } from './payloads.js'

/**
 * 채팅 명령 와이어(chat-channels-and-tell 스펙 D15). commands.ts가 800줄 상한에 가까워 accountCommands.ts
 * 선례대로 따로 두고 clientCommandSchema에는 variant 이름만 나열해 등록한다. 와이어는 옮기기 전과 같다.
 *
 * - `chat:message` — 채널로 발화 대상 범위를 지목한다.
 * - `chat:emote` — 감정표현 별칭과 선택적 대상·부가 텍스트.
 */

/**
 * 감정표현 별칭(emote)의 상한 — 인바운드 chat:emote 전용이라 아웃바운드와 공유하지 않고 여기 둔다.
 * text·target 상한은 아웃바운드 chat:said와 공유하므로 payloads.ts(CHAT_TEXT_MAX·CHAT_TARGET_MAX)에
 * 단일 출처를 둔다. 프레임 상한(MAX_FRAME_BYTES)은 프레임 전체만 막으므로 전파 대상 필드는 필드 단위
 * 상한을 둔다(DoS 방어 floor).
 */
export const CHAT_EMOTE_MAX = 64

// 자유채팅 — 채널로 발화 대상 범위를 지목한다. text는 발화 내용. id는 상관 키.
// text는 freeTextPayloadSchema를 spread하지 않고 직접 선언한다 — 채널 전파 대상이라 CHAT_TEXT_MAX
// 상한을 둬야 하는데, spread한 building block의 text는 상한이 없다(debug:echo는 fan-out이 아니라 상한 없이 유지).
export const chatMessageCommandSchema = z.strictObject({
  type: z.literal('chat:message'),
  channel: z.enum(['say', 'yell', 'broadcast']),
  text: z.string().min(1).max(CHAT_TEXT_MAX),
  id: z.string().optional(),
})

// 감정표현 — emote 별칭(값 검증은 E7 — Open Q4). target은 대상 캐릭터(선택). text는 선택적 부가 텍스트.
// freeTextPayloadSchema.shape를 spread하지 않는다 — 그 shape의 text는 필수라 "선택적 부가 text"
// 의도와 충돌한다. 따라서 text를 optional로 직접 선언한다. 세 자유 텍스트 필드에 상한을 둔다(전파 대상).
export const chatEmoteCommandSchema = z.strictObject({
  type: z.literal('chat:emote'),
  emote: z.string().min(1).max(CHAT_EMOTE_MAX),
  target: z.string().min(1).max(CHAT_TARGET_MAX).optional(),
  text: z.string().min(1).max(CHAT_TEXT_MAX).optional(),
  id: z.string().optional(),
})
