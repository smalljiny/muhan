// 칭호·묘사 결과 이벤트의 로그 한 행 문구를 만드는 순수 함수(title-description-commands 스펙 §3.7).
// 문구는 shared TITLE_DESCRIPTION_TEXT 하나를 쓴다. describeEvent는 위임만 한다.
import { displayTitle, TITLE_DESCRIPTION_TEXT, type ServerEvent } from 'shared/protocol'

type TitleEvent = Extract<ServerEvent, { type: 'character:title' }>

function describeTitle({ change, title, class: classCode, level, name }: TitleEvent): string {
  switch (change) {
    // alias.c:331
    case 'current':
      return TITLE_DESCRIPTION_TEXT.titleCurrent(displayTitle(title, classCode, level, true), name)
    // alias.c:344
    case 'set':
      return TITLE_DESCRIPTION_TEXT.titleChanged(displayTitle(title, classCode, level, true), name)
    // alias.c:368 — 직업·레벨 칭호로 돌아가며 자르지 않는다
    case 'cleared':
      return TITLE_DESCRIPTION_TEXT.titleChanged(displayTitle(null, classCode, level, false), name)
  }
}

/** 칭호·묘사 이벤트 한 행의 표시 문자열. undefined면 다른 이벤트다(호출자가 다른 규칙으로 그린다). */
export function describeTitleDescriptionEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'character:title':
      return describeTitle(event)
    // command12.c:482·496
    case 'character:described':
      return event.description === ''
        ? TITLE_DESCRIPTION_TEXT.descriptionCleared
        : TITLE_DESCRIPTION_TEXT.descriptionSet(event.description)
    default:
      return undefined
  }
}
