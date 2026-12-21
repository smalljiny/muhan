// 게시판 이벤트의 로그 한 행 문구를 만드는 순수 함수(room-bulletin-boards 스펙 §1.1.1·§3.6·D12, 계획 Story 9).
// describeEvent는 위임만 한다. 원문은 legacy/muhan/src/board.c이고 문구는 shared `BOARD_TEXT`가 단일 출처다.
// - board:listing — 0행이면 "등록된 게시물이 없습니다."(:124-129). 아니면 머리·`-` 75개(:141-143) 뒤 행마다
//   `" %4d %-12s %02d/%02d %4d %4d %-40s"`(:156-159). 올린이·제목 폭은 원본 바이트 폭(한글 2)으로 채우고
//   넘치면 자르지 않는다. 음수 `readnum`(삭제됨, DM에게만 보임)은 그대로 찍는다.
// - board:article — 머리 두 줄과 `-` 63개(:367-374) 뒤 본문 줄(:385-386). 연도는 네 자리로 쓴다(D12 — 원문
//   `19%d년` 결함은 옮기지 않는다).
// - board:composing — 제목 프롬프트(:249). 입력란 자리표시도 같은 문구를 보인다.
// - board:posted(:309)·board:deleted(:448·451)·board:observed(:106·219·365) — 원문 한 줄. 관찰 문구의 `%M이`는
//   클라이언트 관례대로 "<이름>님이"다.
// - 날짜는 Asia/Seoul 부분값으로 조립한다(describeMailEvent.ts 선례).
import { BOARD_TEXT, type ServerEvent } from 'shared/protocol'

import { padLegacy } from './legacyPad'

type BoardListingEvent = Extract<ServerEvent, { type: 'board:listing' }>
type BoardArticleEvent = Extract<ServerEvent, { type: 'board:article' }>
type BoardObservedAction = Extract<ServerEvent, { type: 'board:observed' }>['action']

// board.c:106·219·365 — 관찰자 통지 문구의 `%M이` 뒤 부분.
const OBSERVED_TEXT: Readonly<Record<BoardObservedAction, string>> = {
  list: '게시판을 봅니다.',
  write: '게시판에 글을 씁니다.',
  read: '게시판의 글을 읽습니다.',
}

const SEOUL_DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
})

interface SeoulDate {
  readonly year: number
  readonly month: number
  readonly day: number
  readonly hour: number
  readonly minute: number
}

/** epoch ms를 서울 시각 숫자 부분값으로 나눈다. */
function seoulDate(epochMs: number): SeoulDate {
  const parts = new Map<string, string>()
  for (const part of SEOUL_DATE_FORMAT.formatToParts(epochMs)) parts.set(part.type, part.value)
  const get = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.get(type) ?? '0')
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
  }
}

const pad = (value: number, width: number, fill: string): string =>
  String(value).padStart(width, fill)

/** 목록 한 행 — `" %4d %-12s %02d/%02d %4d %4d %-40s"`(board.c:156-159). */
function describeListingRow(entry: BoardListingEvent['entries'][number]): string {
  const date = seoulDate(entry.postedAt)
  return [
    '',
    pad(entry.number, 4, ' '),
    padLegacy(entry.author, 12),
    `${pad(date.month, 2, '0')}/${pad(date.day, 2, '0')}`,
    pad(entry.lineCount, 4, ' '),
    pad(entry.readnum, 4, ' '),
    padLegacy(entry.title, 40),
  ].join(' ')
}

function describeListing(event: BoardListingEvent): string {
  if (event.entries.length === 0) return BOARD_TEXT.noPosts
  return [BOARD_TEXT.listHeader, '-'.repeat(75), ...event.entries.map(describeListingRow)].join(
    '\n',
  )
}

/** 글 머리 세 줄(board.c:367-374) 뒤 본문. */
function describeArticle(event: BoardArticleEvent): string {
  const d = seoulDate(event.postedAt)
  return [
    `번호: ${event.number}  올린이: ${event.author}  제목: ${event.title}`,
    `올린날: ${d.year}년 ${d.month}월 ${d.day}일 ${d.hour}시 ${d.minute}분  ` +
      `총줄수: ${event.lineCount}  읽은횟수: ${event.readnum}`,
    '-'.repeat(63),
    ...event.lines,
  ].join('\n')
}

/** 게시판 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeBoardEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'board:listing':
      return describeListing(event)
    case 'board:article':
      return describeArticle(event)
    case 'board:composing':
      return BOARD_TEXT.titlePrompt
    case 'board:posted':
      return BOARD_TEXT.posted
    case 'board:deleted':
      return event.restored ? BOARD_TEXT.restored : BOARD_TEXT.deleted
    case 'board:observed':
      return `${event.actor}님이 ${OBSERVED_TEXT[event.action]}`
    default:
      return undefined
  }
}
