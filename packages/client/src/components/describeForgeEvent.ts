// 대장간 이벤트의 로그 한 행 문구를 만드는 순수 함수(smithy-forge-commands 스펙 §3.5·D10).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// 문구는 shared FORGE_TEXT 하나를 쓴다. 관찰 문구는 원본 `%M이` 출력대로 사람 이름에 `님`을 붙이고
// 고정 조사 `이`와 원문의 겹친 공백을 그대로 잇는다.
import { FORGE_TEXT, type ServerEvent } from 'shared/protocol'

/** 대장간 이벤트 한 행의 표시 문자열. undefined면 대장간 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeForgeEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    // command7.c:714·:929 — 종류 질문은 쓰기 허락 때 이벤트 로그에만 한 번 나온다.
    case 'forge:composing':
      return FORGE_TEXT.kindPrompt
    // command7.c:848·:1090
    case 'forge:made':
      return FORGE_TEXT.made
    // command7.c:849·:1091
    case 'forge:observed':
      return `${event.actor.name}님이${FORGE_TEXT.observedTail}`
    default:
      return undefined
  }
}
