// 채팅 발화·채널 결과 한 행 문구를 만드는 순수 함수(chat-channels-and-tell 스펙 D15).
// describeEvent.ts가 800줄 상한에 가까워 describeAccountEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// chat:said(방·전역 채널 발화)는 `[<머리말>] <speakerName>: <text>` 한 줄로 쓴다. 머리말은 채널별 한국어
// 표시(말·외침·표현·잡담·환호, D8)다(`[외침] 가람: …`). 본인 발화도 같은 형태로 쓴다 — 화자 이름은
// 서버가 발화 시점에 실어 보내므로 selfCharacterId로 가르지 않는다. 화자가 수신자에게 투명이라 speakerName이
// null이면 화자 자리에 `누군가`를 쓴다(#259 D3, `[말] 누군가: …`).
//
// 나머지 채팅 결과는 원본 문장을 그대로 옮긴다(D8).
// - chat:tellSent·chat:told — 이야기 보냄·받음(command4.c:460-469). 원본 `%M%j`는 조사를 이름의 받침으로 고른다.
//   받는 사람에게 투명한 발신자(speakerName null)는 `누군가`로 그린다.
// - chat:yellEchoed — 인접 방 외침(command6.c:56-63). 원본처럼 본문 끝에 `!`를 붙인다.
// - chat:ignoreList·chat:ignoreChanged — 듣기거부 목록·추가·삭제(command9.c:577-637).
// - chat:acted·chat:notice — 감정표현 결과(action.c:106-274)와 전 서버 공지는 describeSocialEvent.ts에 위임한다.
// 문자열은 React 텍스트 노드로만 렌더되므로 여기서 이스케이프하지 않는다.

import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'
import { type ChatSaidEvent, chatSaidParts } from './chatSaidParts'
import { describeSocialEvent } from './describeSocialEvent'

function describeChatSaid(event: ChatSaidEvent): string {
  const { label, speaker, text } = chatSaidParts(event)
  return `[${label}] ${speaker}: ${text}`
}

export function describeChatEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'chat:said':
      return describeChatSaid(event)
    case 'chat:tellSent':
      return `당신은 ${event.targetName}에게 "${event.text}"라고 이야기합니다.`
    case 'chat:told':
      return `${withJosa(event.speakerName ?? '누군가', '이/가')} 당신에게 "${event.text}"라고 이야기합니다.`
    case 'chat:yellEchoed':
      return `누군가가 "${event.text}!"라고 외쳤습니다.`
    case 'chat:ignoreList':
      return `듣기 거부된 사용자: ${event.names.length > 0 ? event.names.join(', ') : '없음'}.`
    case 'chat:ignoreChanged':
      return event.change === 'added'
        ? `${event.name}님을 이야기 듣기 거부 대상에 추가합니다.`
        : `${event.name}님을 이야기 듣기 거부 대상에서 삭제합니다.`
    case 'chat:acted':
    case 'chat:notice':
      return describeSocialEvent(event)
    default:
      return undefined
  }
}
