// 검색·추적·물건 숨기기 이벤트의 로그 한 행 문구를 만드는 순수 함수(search-track-skills 스펙 §3.8,
// hide-room-object 스펙 §3.4).
// describeEvent.ts가 800줄 상한에 가까워 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// 원본 command5.c search(:549-641)·command4.c track(:881-930)의 문구다. 물건·몬스터·사람 이름의 조사는
// 받침에 맞춰 `을/를`에서 고른다. 찾은 사람은 원본 `%S`라 `님`이 없고, 관찰자 행위자는 원본 `%M`이라 `<이름>님`에
// 조사 `이`를 고정한다. 원본은 찾을 때마다 한 줄씩 print하지만 포트는 한 이벤트의 finds를 `\n`으로 잇는다.
//
// 물건 숨기기(world:itemHid·world:itemHideObserved)는 command5.c hide의 물건 갈래(:821-828) 문구다. 원문은 시도
// 문장 뒤 성공 문장을 줄바꿈으로 잇지만 자기 은신(world:hid)처럼 공백 하나로 잇는다. 관찰자 문구의 이름과 물건
// 조사는 원문 `%j`대로 받침으로 고르고 `님`은 붙이지 않는다(world:hideObserved와 같다).
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

type SearchFind = Extract<ServerEvent, { type: 'world:searched' }>['finds'][number]

// command5.c:639
const NOTHING_FOUND_TEXT = '당신은 아무것도 찾지 못했습니다.'
// command4.c:915
const TRACK_FAILED_TEXT = '추적 실패!'
// command4.c:920
const TRACK_NONE_TEXT = '아무런 흔적이 남아있지 않습니다.'

// command5.c:821
const ITEM_HIDE_ATTEMPT_TEXT = '당신은 그것을 숨겨보려고 합니다.'
// command5.c:827
const ITEM_HIDE_SUCCESS_TEXT = '당신은 성공적으로 숨겼습니다.'

/** 찾은 항목 하나의 원본 문구. */
function describeFind(find: SearchFind): string {
  switch (find.kind) {
    case 'exit':
      // command5.c:597
      return `출구를 찾았습니다: ${find.name}.`
    case 'item':
      // command5.c:607
      return `당신은 ${withJosa(find.name, '을/를')} 찾았습니다.`
    case 'player':
    case 'creature':
      // command5.c:618 · command5.c:628
      return `당신은 숨어있는 ${withJosa(find.name, '을/를')} 찾아내었습니다.`
  }
}

/** 검색·추적·물건 숨기기 이벤트 한 행의 표시 문자열. undefined면 이 모듈의 이벤트가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeSearchTrackEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'world:searched':
      return event.finds.length === 0
        ? NOTHING_FOUND_TEXT
        : event.finds.map(describeFind).join('\n')
    case 'world:searchObserved': {
      // command5.c:633
      const lines = [`${event.actor.name}님이 주변을 샅샅이 뒤져봅니다.`]
      // command5.c:636
      if (event.found) lines.push(`${event.actorMale ? '그' : '그녀'}가 뭘 발견한것 같군요!`)
      return lines.join('\n')
    }
    case 'world:tracked':
      if (event.outcome === 'failed') return TRACK_FAILED_TEXT
      if (event.outcome === 'none' || event.direction === null) return TRACK_NONE_TEXT
      // command4.c:924
      return `${event.direction}쪽으로 흔적이 나 있습니다.`
    case 'world:trackObserved':
      // command4.c:926
      return `${event.actor.name}님이 적이 지나간 흔적을 찾았습니다.`
    case 'world:itemHid':
      return event.succeeded
        ? `${ITEM_HIDE_ATTEMPT_TEXT} ${ITEM_HIDE_SUCCESS_TEXT}`
        : ITEM_HIDE_ATTEMPT_TEXT
    case 'world:itemHideObserved': {
      const actorAndItem = `${withJosa(event.actor.name, '이/가')} ${withJosa(event.itemName, '을/를')}`
      // command5.c:822
      const attempt = `${actorAndItem} 숨겨보려고 합니다.`
      // command5.c:828
      return event.succeeded ? `${attempt} ${actorAndItem} 어딘가 숨깁니다.` : attempt
    }
    default:
      return undefined
  }
}
