// chat:said 한 행을 머리말·화자·본문 조각으로 나누는 순수 함수.
// describeChatSaid(문자열 출력)와 ChatSaidLine(화자 요소 분리 렌더)이 같은 규칙을 쓰도록 한 곳에 둔다.
// - label: say 채널은 '말', 그 밖 채널은 채널 이름 그대로다.
// - speaker: 화자가 수신자에게 투명이면(speakerName null) '누군가'다.
import type { ServerEvent } from 'shared/protocol'

export type ChatSaidEvent = Extract<ServerEvent, { type: 'chat:said' }>

export interface ChatSaidParts {
  label: string
  speaker: string
  text: string
}

export function chatSaidParts(event: ChatSaidEvent): ChatSaidParts {
  return {
    label: event.channel === 'say' ? '말' : event.channel,
    speaker: event.speakerName ?? '누군가',
    text: event.text,
  }
}
