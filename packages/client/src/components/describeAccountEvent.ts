// 계정 명령 결과·설정 목록 이벤트의 로그 한 행 문구를 만드는 순수 함수(account-environment-commands 스펙 D13).
// describeEvent.ts가 800줄 상한에 가까워 describeBankEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// character:options(설정 목록)는 오라클(command5.c flag_list()) 머리와 도망수치 줄만 개행 하나로 이은 문자열
// 하나로 쓴다 — `현재 설정 상태:\n  도망수치  : <값>`. 값은 원문 `%-6d`대로 `padEnd(6)`, 꺼짐(null)은 `미설정`이다.
// 미이식 키 줄과 꼬리 `[설정 도움말]…` 줄은 내지 않는다(D8). 이벤트 하나를 두 행으로 쪼개지 않고, 개행·정렬
// 공백은 EventLog가 이 행에만 pre-wrap으로 보존한다(D13).
// character:optionCleared(해제 결과)는 오라클(command5.c clear()) 문구를 쓴다 — 도망수치 `도망수치 설정이
// 해제되었습니다.`, 패거리귀환 `광장으로 귀환합니다.`(c5:1057-1060), 수동공격 `이제부터 자동으로 공격합니다.`(c5:1049-1052).
// 문구는 키별 Record 맵에서 고른다 — 설정 키 enum이 늘면 맵 누락이 컴파일 오류가 된다.
import type { ServerEvent } from 'shared/protocol'

type CharacterOptionsEvent = Extract<ServerEvent, { type: 'character:options' }>
type ClearedOptionKey = Extract<ServerEvent, { type: 'character:optionCleared' }>['option']

const OPTION_CLEARED_TEXT: Readonly<Record<ClearedOptionKey, string>> = {
  wimpy: '도망수치 설정이 해제되었습니다.',
  familyRecall: '광장으로 귀환합니다.',
  manualAttack: '이제부터 자동으로 공격합니다.',
}

// 원문 `%-6d` — 6칸 왼쪽 정렬. 머리와 도망수치 줄 사이 개행은 EventLog의 pre-wrap이 보존한다(D13).
function describeCharacterOptions(event: CharacterOptionsEvent): string {
  const wimpy = event.wimpy === null ? '미설정' : String(event.wimpy).padEnd(6)
  return `현재 설정 상태:\n  도망수치  : ${wimpy}`
}

/** 계정 명령 결과·설정 목록 이벤트의 표시 문자열. 이 모듈이 맡지 않는 이벤트는 undefined다. */
export function describeAccountEvent(event: ServerEvent): string | undefined {
  if (event.type === 'character:options') return describeCharacterOptions(event)
  if (event.type === 'character:optionCleared') return OPTION_CLEARED_TEXT[event.option]
  return undefined
}
