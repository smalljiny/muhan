// 명명·기억 이벤트의 로그 한 행 문구를 만드는 순수 함수(item-rename-stone-memory 스펙 §3.7·D12).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// 문구는 shared RENAME_REMEMBER_TEXT 하나를 쓴다. 관찰 문구는 원본 `%M` 출력대로 사람 이름에 `님`을 붙이고
// 고정 부분을 잇는다. 기억 관찰 둘째 줄은 원문대로 조사 없이 `<이름>님초인의 돌이…`로 붙는다.
import { RENAME_REMEMBER_TEXT as TEXT, type ServerEvent } from 'shared/protocol'

/** 명명·기억 이벤트 한 행의 표시 문자열. undefined면 명명·기억 이벤트가 아니다. */
export function describeRenameRememberEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    // command8.c:1096-1098
    case 'item:renamed':
      return TEXT.renamed
    // command8.c:1100
    case 'item:renameObserved':
      return `${event.actor.name}님${TEXT.renameObservedTail}`
    // command8.c:1139-1140
    case 'item:remembered':
      return TEXT.remembered
    // command8.c:1137-1138 — 두 줄을 공백 하나로 잇는다.
    case 'item:rememberObserved': {
      const who = `${event.actor.name}님`
      return `${who}${TEXT.rememberObservedTail} ${who}${TEXT.rememberObservedGlowTail}`
    }
    default:
      return undefined
  }
}
