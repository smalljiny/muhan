import { z } from 'zod'
import {
  CHARACTER_NAME_MAX,
  CHAT_TARGET_MAX,
  CHAT_TEXT_MAX,
  correlationIdFieldSchema,
} from './payloads.js'
import { socialActionSchema } from './socialActions.js'

/**
 * 채팅 명령 와이어(chat-channels-and-tell 스펙 D15). commands.ts가 800줄 상한에 가까워 accountCommands.ts
 * 선례대로 따로 두고 clientCommandSchema에는 variant 이름만 나열해 등록한다.
 *
 * - `chat:message` — 방 채팅(말·외침·표현). 채널로 발화 대상 범위를 지목한다.
 * - `chat:action` — 감정표현 정규 동사(허용 목록)와 선택적 대상 질의·서수·부사 원문. target은 서버가 방에서
 *   해석할 질의일 뿐 표시에 쓰지 않는다(social-actions-and-world-notices D3).
 * - `chat:global` — 전역 채널(잡담·환호). 게이트·비용·응답이 있어 방 채팅과 명령을 나눈다(D1).
 * - `chat:tell`·`chat:reply` — 개인 채널(이야기·대답).
 * - `chat:ignore` — 접속 단위 개인 거부 목록(듣기거부). target을 생략하면 목록 조회다.
 */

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
  id: correlationIdFieldSchema,
})

// 감정표현 — action은 40개 정규 동사 enum(D1). target은 대상 질의, ordinal은 같은 이름 중 몇 번째(1부터),
// text는 동사 앞 원문 전체(부사 원문). 서수만 있고 대상이 없는 프레임은 뜻이 없어 거부한다.
export const chatActionCommandSchema = z
  .strictObject({
    type: z.literal('chat:action'),
    action: socialActionSchema,
    target: z.string().min(1).max(CHAT_TARGET_MAX).optional(),
    ordinal: z.int().min(1).optional(),
    text: chatText.optional(),
    id: correlationIdFieldSchema,
  })
  .refine((c) => c.ordinal === undefined || c.target !== undefined, {
    path: ['ordinal'],
    message: 'chat:action.ordinal은 target과 함께만 실을 수 있다',
  })

// 전역 채널 — 잡담(broadcast)·환호(cheer). 레벨·침묵·HP 비용 판정은 서버가 한다(D1·D2).
export const chatGlobalCommandSchema = z.strictObject({
  type: z.literal('chat:global'),
  channel: z.enum(['broadcast', 'cheer']),
  text: chatText,
  id: correlationIdFieldSchema,
})

// 이야기 — target은 대상 캐릭터 이름(캐릭터 이름 상한), text는 전할 말.
export const chatTellCommandSchema = z.strictObject({
  type: z.literal('chat:tell'),
  target: characterName,
  text: chatText,
  id: correlationIdFieldSchema,
})

// 대답 — 마지막으로 이야기를 보낸 상대에게 답한다. 상대는 서버가 연결 단위로 기억한다.
export const chatReplyCommandSchema = z.strictObject({
  type: z.literal('chat:reply'),
  text: chatText,
  id: correlationIdFieldSchema,
})

// 듣기거부 — target이 있으면 거부 목록에서 토글하고, 생략하면 목록을 조회한다.
export const chatIgnoreCommandSchema = z.strictObject({
  type: z.literal('chat:ignore'),
  target: characterName.optional(),
  id: correlationIdFieldSchema,
})
