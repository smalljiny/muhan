// 줄임말 표 이벤트(alias:table)의 로그 한 행 문구를 만드는 순수 함수(command-aliases 스펙 D3·D15).
// describeEvent.ts가 800줄 상한에 가까워 describeAccountEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// - list: 원본 ply_aliases(alias.c:164-172). 빈 표면 `설정된 줄임말이 없습니다.`, 아니면 머리 `줄임말:` 다음
//   행마다 `  %-14s: %s`를 개행으로 잇는다. 이름 칸은 원본 EUC-KR 바이트 폭(한글 2칸)으로 채운다(legacyPad 재사용).
//   개행·정렬 공백은 GameLog가 MULTILINE_EVENT_TYPES로 보존한다. 원본의 꼬리 개행은 내지 않는다.
// - set: alias.c:225, deleted: alias.c:187 원문 한 줄.
// - sync: 진입·재개 직후의 조용한 동기화라 로그 줄을 쓰지 않는다(null).
import { ALIAS_LIST_NAME_WIDTH, ALIAS_TEXT, type ServerEvent } from 'shared/protocol'
import { padLegacy } from './legacyPad'

type AliasTableEvent = Extract<ServerEvent, { type: 'alias:table' }>

/** 줄임말 표 이벤트의 표시 문자열. 줄임말 이벤트가 아니면 undefined, 로그 줄을 쓰지 않으면 null이다. */
export function describeAliasEvent(event: ServerEvent): string | null | undefined {
  if (event.type !== 'alias:table') return undefined
  switch (event.reason) {
    case 'sync':
      return null
    case 'list':
      return describeAliasList(event.entries)
    case 'set':
      return ALIAS_TEXT.set
    case 'deleted':
      return ALIAS_TEXT.deleted
  }
}

function describeAliasList(entries: AliasTableEvent['entries']): string {
  if (entries.length === 0) return ALIAS_TEXT.none
  const rows = entries.map(
    ({ name, body }) => '  ' + padLegacy(name, ALIAS_LIST_NAME_WIDTH) + ': ' + body,
  )
  return [ALIAS_TEXT.listHeader, ...rows].join('\n')
}
