// chat:said 한 행을 머리말·화자·본문 조각으로 나누는 순수 함수.
// describeChatSaid(문자열 출력)와 ChatSaidLine(화자 요소 분리 렌더)이 같은 규칙을 쓰도록 한 곳에 둔다.
// - label: 채널별 한국어 머리말(말·외침·표현·감정·잡담·환호, chat-channels-and-tell 스펙 D8)이다.
//   CHANNEL_LABEL이 채널 열거 전체를 키로 요구하므로 채널이 늘면 머리말 누락이 컴파일 오류가 된다.
// - speaker: 화자가 수신자에게 투명이면(speakerName null) '누군가'다.
import type { ServerEvent } from 'shared/protocol'

export type ChatSaidEvent = Extract<ServerEvent, { type: 'chat:said' }>

export interface ChatSaidParts {
  label: string
  speaker: string
  text: string
}

const CHANNEL_LABEL: Readonly<Record<ChatSaidEvent['channel'], string>> = {
  say: '말',
  yell: '외침',
  pose: '표현',
  emote: '감정',
  broadcast: '잡담',
  cheer: '환호',
}

export function chatSaidParts(event: ChatSaidEvent): ChatSaidParts {
  return {
    label: CHANNEL_LABEL[event.channel],
    speaker: event.speakerName ?? '누군가',
    text: event.text,
  }
}
