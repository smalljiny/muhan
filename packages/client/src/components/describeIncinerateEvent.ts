// 태워·소각 이벤트의 로그 한 행 문구를 만드는 순수 함수(item-burn-appraise 스펙 §3.5·D4).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// 사람 이름에는 원본 `%M`(crt_str) 출력대로 `님`을 붙이고, 물건 이름의 조사는 받침에 맞춰 `을/를`에서 고른다.
// 원본은 문구마다 `\n`으로 줄을 바꾸지만 두 이벤트는 EventLog pre-wrap 대상이 아니라 한 행에 공백으로 잇는다
// (버리기 제물 문구 선례). 끝 마침표는 원문대로 보존한다.
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

// command2.c:1744
const REWARD_TEXT = '당신은 약간의 상금과 경험을 받았습니다.'
// command2.c:1746
const SELF_JACKPOT_TEXT = '신이 당신의 정성이 갸륵해서 경험치와 돈벼락을 내립니다.'

/** 태워 이벤트 한 행의 표시 문자열. undefined면 태워 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeIncinerateEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'item:incinerated': {
      // command2.c:1738
      const lines = [`당신은 ${withJosa(event.itemName, '을/를')} 태웠습니다.`, REWARD_TEXT]
      if (event.jackpot) lines.push(SELF_JACKPOT_TEXT)
      return lines.join(' ')
    }
    case 'item:incinerateObserved': {
      const actor = `${event.actor.name}님`
      // command2.c:1739
      const lines = [`${actor}이 ${withJosa(event.itemName, '을/를')} 태웠습니다.`]
      // command2.c:1747
      if (event.jackpot) lines.push(`신이 ${actor}에게 경험치와 돈벼락을 내립니다.`)
      return lines.join(' ')
    }
    default:
      return undefined
  }
}
