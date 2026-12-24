// composer 게시글 초안(web-client-compose-box 스펙 §3.1·§3.5). 원본은 write_board(board.c:248-319)이다.
// - 제목과 쓰는 글은 글쓰기 칸이 들고, 상태에는 종류만 둔다. 한 줄씩 받지 않으므로 갈래 처리기가 없다.
// - 그만두면 원본의 취소 문구(board.c:258·281)를 남긴다.
// composer.ts와 composerState.ts를 import하지 않는다(순환 의존).

import { BOARD_TEXT, type ClientCommand } from 'shared/protocol'

export interface BoardComposerState {
  readonly kind: 'board'
}

export const BOARD_CANCELLED: string = BOARD_TEXT.cancelled

export function startBoardComposer(): BoardComposerState {
  return { kind: 'board' }
}

export function boardPostCommand(title: string, lines: readonly string[]): ClientCommand {
  return { type: 'board:post', title, lines: [...lines] }
}
