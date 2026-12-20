// 채팅 발화·채널 결과 한 행 문구를 만드는 순수 함수(chat-channels-and-tell 스펙 D15).
// describeEvent.ts가 800줄 상한에 가까워 describeAccountEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// chat:said(방 채팅 등 채널 발화)는 `[<채널 표시>] <speakerName>: <text>` 한 줄로 쓴다. 채널 표시는 say면 `말`,
// 그 밖의 채널(yell·broadcast·emote)은 채널 이름 그대로다(`[yell] 가람: …`). 본인 발화도 같은 형태로 쓴다 —
// 화자 이름은 서버가 발화 시점에 실어 보내므로 selfCharacterId로 가르지 않는다. 화자가 수신자에게 투명이라
// speakerName이 null이면 화자 자리에 `누군가`를 쓴다(#259 D3, `[말] 누군가: …`). 문자열은 React 텍스트 노드로만
// 렌더되므로 여기서 이스케이프하지 않는다.

import type { ServerEvent } from 'shared/protocol'
import { type ChatSaidEvent, chatSaidParts } from './chatSaidParts'

function describeChatSaid(event: ChatSaidEvent): string {
  const { label, speaker, text } = chatSaidParts(event)
  return `[${label}] ${speaker}: ${text}`
}

export function describeChatEvent(event: ServerEvent): string | undefined {
  if (event.type === 'chat:said') return describeChatSaid(event)
  return undefined
}
