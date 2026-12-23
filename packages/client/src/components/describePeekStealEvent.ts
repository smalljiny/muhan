// 엿봐·훔쳐 이벤트의 로그 한 행 문구를 만드는 순수 함수(기준 문서 엿봐·훔쳐 입력란·표시).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// 원본 command4.c peek(:940-1028)·command6.c steal(:723-884)의 문구다. 행위자는 원본 `%M`이라
// `<이름>님`에 조사 `이`를 고정하고, 대상은 사람이면 `<이름>님`, 몬스터면 이름 그대로다. 물건 조사는
// 받침에 맞춰 `을/를`에서 고른다. 엿봐 목록은 이름만 잇는다(같은 이름 묶음·강화치 표지 없음, PS10).
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

type VictimKind = Extract<ServerEvent, { type: 'world:stole' }>['victimKind']

// command4.c:1005
const PEEK_FAILED_TEXT = '실패하였습니다!'
// command6.c:855
const STOLEN_TEXT = '훔쳤습니다.'
// command6.c:869
const STEAL_FAILED_TEXT = '실패하였습니다.'
// command6.c:870 — 원본대로 성별과 무관하게 `그가`다.
const CREATURE_ATTACKS_TEXT = '그가 당신을 공격합니다.'

/** 원본 `%M` 대상 이름 — 사람은 `님`을 붙이고 몬스터는 이름 그대로다. */
function victimLabel(name: string, kind: VictimKind): string {
  return kind === 'player' ? `${name}님` : name
}

/** 엿봐·훔쳐 이벤트 한 행의 표시 문자열. undefined면 엿봐·훔쳐 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describePeekStealEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'world:peeked': {
      if (event.outcome === 'failed') return PEEK_FAILED_TEXT
      const pronoun = event.targetMale ? '그' : '그녀'
      // command4.c:1018-1024
      return event.items.length === 0
        ? `${pronoun}는 아무것도 들고 있지 않습니다.`
        : `${pronoun}의 소지품: ${event.items.join(', ')}`
    }
    case 'world:peekNoticed':
      // command4.c:1012
      return `${event.actor.name}님이 당신의 소지품을 슬쩍 엿봅니다.`
    case 'world:peekObserved':
      // command4.c:1013-1015
      return `${event.actor.name}님이 ${victimLabel(event.targetName, event.targetKind)}의 소지품을 슬쩍 엿봅니다.`
    case 'world:stole':
      if (event.outcome === 'stolen') return STOLEN_TEXT
      return event.victimKind === 'creature'
        ? `${STEAL_FAILED_TEXT}\n${CREATURE_ATTACKS_TEXT}`
        : STEAL_FAILED_TEXT
    case 'world:stealNoticed':
      // command6.c:876-877
      return `${event.actor.name}님이 당신에게서 ${withJosa(event.itemName, '을/를')} 훔치려고 합니다.`
    case 'world:stealObserved':
      // command6.c:871-873
      return `${event.actor.name}님이 ${victimLabel(event.victimName, event.victimKind)}에게서 물건을 훔치려고 합니다.`
    default:
      return undefined
  }
}
