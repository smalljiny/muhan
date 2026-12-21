// 직업전환 이벤트의 로그 한 행 문구를 만드는 순수 함수(class-change-command 스펙 §3.7).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// 문구는 shared CLASS_CHANGE_TEXT 하나를 쓴다. 확인 질문은 원문 두 줄을 공백 하나로 이어 한 행으로 쓰고,
// 프롬프트 끝 입력 표시(`: `)는 composer 자리표시가 맡으므로 버린다.
import { CLASS_CHANGE_TEXT, type ServerEvent } from 'shared/protocol'

/** 직업전환 이벤트 한 행의 표시 문자열. undefined면 직업전환 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeClassChangeEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    // command7.c:1181-1187
    case 'progress:classChangeComposing':
      return `${CLASS_CHANGE_TEXT.insufficientExp} ${CLASS_CHANGE_TEXT.confirmQuestion}`
    // command7.c:1168
    case 'progress:classChanged':
      return CLASS_CHANGE_TEXT.changed
    default:
      return undefined
  }
}
