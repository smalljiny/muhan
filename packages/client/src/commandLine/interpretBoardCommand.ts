// 게시판 동사(게시판·써·글삭제)와 `<번호> 읽어` 분기의 입력란 해석(room-bulletin-boards 스펙 §3.6, 계획 Story 8).
// 원본 동사는 global.c:310·381-383, 처리는 board.c:66-456·magic1.c:364-373이다. 게시판 판정·권한은 서버가 맡는다.
// - look_board·writeboard — 인자를 보지 않는다.
// - del_board — 첫 인자가 `게시판`이 아니면 사용법 거부(board.c:402-406), 번호(첫 인자 서수)가 1 미만이거나
//   999999를 넘으면 범위 밖 거부다(OQ5(2), 와이어 스키마 범위와 같다). 번호 1의 클래스 판정은 서버가 한다.
// - 읽기 — 동사 서수 > 1이고 인자가 없을 때 interpretItemUseCommand가 interpretBoardRead로 넘긴다.

import { BOARD_NUMBER_MAX, BOARD_TEXT } from 'shared/protocol'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

export type BoardHandler = 'look_board' | 'writeboard' | 'del_board'

const BOARD_WORD = '게시판'

/** 번호가 와이어 범위(min~999999) 밖인지 — Infinity·음수 포함. */
function outOfRange(number: number, min: number): boolean {
  return !Number.isSafeInteger(number) || number < min || number > BOARD_NUMBER_MAX
}

/** `<번호> 읽어`(번호 > 1)를 게시판 읽기로 푼다. 999999를 넘으면 범위 밖 거부다. */
export function interpretBoardRead(verbValue: number): CommandLineInterpretation {
  if (outOfRange(verbValue, 2)) return reject(BOARD_TEXT.outOfRange)
  return command({ type: 'board:read', number: verbValue })
}

/** 게시판 동사 한 줄을 와이어 명령 또는 원문 거부로 푼다. */
export function interpretBoardCommand(
  handler: BoardHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  if (handler === 'look_board') return command({ type: 'board:list' })
  if (handler === 'writeboard') return command({ type: 'board:compose' })
  const first = parsed.args[0]
  if (first?.word !== BOARD_WORD) return reject(BOARD_TEXT.deleteUsage)
  if (outOfRange(first.ordinal, 1)) return reject(BOARD_TEXT.outOfRange)
  return command({ type: 'board:delete', number: first.ordinal })
}
