// 게시판 이벤트의 로그 한 행 문구를 만드는 순수 함수(room-bulletin-boards 스펙 §1.1.1·§3.6·D12, 계획 Story 9).
// describeEvent는 위임만 한다. 원문은 legacy/muhan/src/board.c이고 문구는 shared `BOARD_TEXT`가 단일 출처다.
// - board:listing — 0행이면 "등록된 게시물이 없습니다."(:124-129). 글이 있으면 줄 대신 표로 그리므로(logTable.ts) null이다.
// - board:article — 늘 표로 그리므로 null이다.
// - board:composing — 제목 프롬프트(:249). 입력란 자리표시도 같은 문구를 보인다.
// - board:posted(:309)·board:deleted(:448·451)·board:observed(:106·219·365) — 원문 한 줄. 관찰 문구의 `%M이`는
//   클라이언트 관례대로 "<이름>님이"다.
import { BOARD_TEXT, type ServerEvent } from 'shared/protocol'

type BoardObservedAction = Extract<ServerEvent, { type: 'board:observed' }>['action']

// board.c:106·219·365 — 관찰자 통지 문구의 `%M이` 뒤 부분.
const OBSERVED_TEXT: Readonly<Record<BoardObservedAction, string>> = {
  list: '게시판을 봅니다.',
  write: '게시판에 글을 씁니다.',
  read: '게시판의 글을 읽습니다.',
}

/** 게시판 이벤트면 표시 문구를, 표로 그리는 이벤트면 null을, 그 밖이면 undefined를 돌려준다. */
export function describeBoardEvent(event: ServerEvent): string | null | undefined {
  switch (event.type) {
    case 'board:listing':
      return event.entries.length === 0 ? BOARD_TEXT.noPosts : null
    case 'board:article':
      return null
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
