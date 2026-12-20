import { z } from 'zod'
import { CHARACTER_NAME_MAX, CHAT_TARGET_MAX, CHAT_TEXT_MAX } from './payloads.js'
import { containsForbiddenChatChars, containsForbiddenNameChars } from './chatText.js'

/**
 * 채팅 발화 이벤트 와이어(chat-channels-and-tell 스펙 D15). events.ts가 800줄 상한에 가까워 accountEvents.ts
 * 선례대로 따로 두고 serverEventSchema에는 이름만 나열해 등록한다. 와이어는 옮기기 전과 같다.
 */

// 채팅 발화 통지 — ChannelDeliveryContext와 1:1 매핑(speaker→speakerCharacterId로 평탄화, speakerName은
// 그대로). 인바운드 chat:message와 이름을 달리해(said vs message) 방향을 판별한다(D-E). channel은 채널 전달
// 컨텍스트와 동일 열거, text·target 상한은 인바운드 chat 명령과 같은 값을 아웃바운드에도 적용한다.
// speakerName은 서버가 전달 전에 해석한 발화 시점의 표시 이름이다 — 미해석 화자의 발화는 서버가 전달하지
// 않으므로 빈 값은 프로토콜 위반으로 거부한다. 화자가 수신자에게 투명이면(PINVIS, 수신자 PDINVI 없음)
// speakerCharacterId·speakerName을 둘 다 null로 싣는다(#259 D2·D7). 한쪽만 null인 프레임은 신원이 남거나
// 표시가 깨지므로 refine으로 거부한다.
export const chatSaidEventSchema = z
  .strictObject({
    type: z.literal('chat:said'),
    channel: z.enum(['say', 'yell', 'broadcast', 'emote']),
    speakerCharacterId: z.string().min(1).nullable(),
    // 생성 이름(createNameSchema)과 같은 이름 금지 문자 규칙 — 두 경로가 같은 이름에 같은 판정을 낸다.
    speakerName: z
      .string()
      .min(1)
      .max(CHARACTER_NAME_MAX)
      .refine((n) => !containsForbiddenNameChars(n), {
        message:
          'chat:said.speakerName은 제어문자·양방향 서식 문자·줄·문단 구분자·보이지 않는 문자·ZWNJ·ZWJ를 담을 수 없다',
      })
      .nullable(),
    // 서버 채팅 핸들러가 전달 전에 본문을 정규화하므로 금지 문자(제어·서식·구분자·보이지 않는 문자)는 계약 위반이다.
    text: z
      .string()
      .min(1)
      .max(CHAT_TEXT_MAX)
      .refine((t) => !containsForbiddenChatChars(t), {
        message:
          'chat:said.text는 제어문자·양방향 서식 문자·줄·문단 구분자·보이지 않는 문자를 담을 수 없다',
      }),
    // target도 서버 채팅 핸들러가 전달 전에 normalizeChatText로 정규화하므로 본문과 같은 금지 문자 규칙을 건다.
    target: z
      .string()
      .min(1)
      .max(CHAT_TARGET_MAX)
      .refine((t) => !containsForbiddenChatChars(t), {
        message:
          'chat:said.target은 제어문자·양방향 서식 문자·줄·문단 구분자·보이지 않는 문자를 담을 수 없다',
      })
      .optional(),
  })
  .refine((e) => (e.speakerCharacterId === null) === (e.speakerName === null), {
    path: ['speakerName'],
    message: 'speakerCharacterId·speakerName은 함께 null이거나 함께 문자열이어야 한다',
  })
