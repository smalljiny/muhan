// chat:said 한 행을 화자·본문 조각으로 나누는 순수 함수.
// describeChatSaid(문자열 출력)와 ChatSaidLine(화자 요소 분리 렌더)이 같은 규칙을 쓰도록 한 곳에 둔다.
// 채널은 줄의 분류 이름(logCategory)이 전하므로 여기서 다루지 않는다.
// - speaker: 화자가 수신자에게 투명이면(speakerName null) '누군가'다.
import type { ServerEvent } from 'shared/protocol'

export type ChatSaidEvent = Extract<ServerEvent, { type: 'chat:said' }>

export interface ChatSaidParts {
  speaker: string
  text: string
}

export function chatSaidParts(event: ChatSaidEvent): ChatSaidParts {
  return {
    speaker: event.speakerName ?? '누군가',
    text: event.text,
  }
}
