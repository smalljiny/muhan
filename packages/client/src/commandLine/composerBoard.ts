// composer 게시판 갈래(room-bulletin-boards 계획 Story 9 T9.3, 스펙 §3.6·D10, OQ5(1)). 원본은 write_board(board.c:248-319).
// - 제목 단계: 본문 금지 문자를 지운 뒤 비면 취소한다(board.c:255-260, OQ5(1)). 아니면 40바이트에서 글자 경계로
//   자른 제목을 두고 작성 안내 두 줄을 notice 하나로 낸 뒤 본문 단계로 간다(board.c:262-272, 계획 결정 12).
// - 본문 단계: `!!`로 시작하면 취소(:276-283), `.`로 시작하면 모은 줄 전부를 `board:post` 하나로 보낸다(:284-310).
//   그 밖의 줄은 금지 문자를 지우고 255바이트로 잘라 모은다(D10). 앞뒤 공백·빈 줄은 남긴다.
// - 100줄이 찬 뒤의 줄은 버리고 안내만 낸다(D10, 포트 문구).
import {
  BOARD_LINE_MAX_BYTES,
  BOARD_MAX_LINES,
  BOARD_TEXT,
  BOARD_TITLE_MAX_BYTES,
  stripForbiddenChatChars,
  truncateLegacyBytes,
} from 'shared/protocol'
import type { ComposerBranch, ComposerStep } from './composer.js'

export type BoardComposerState =
  | { readonly kind: 'board'; readonly stage: 'title' }
  | {
      readonly kind: 'board'
      readonly stage: 'body'
      readonly title: string
      readonly lines: readonly string[]
    }

/** 게시판 갈래 시작 상태 — 제목 단계. */
export function startBoardComposer(): BoardComposerState {
  return { kind: 'board', stage: 'title' }
}

function normalize(line: string, maxBytes: number): string {
  return truncateLegacyBytes(stripForbiddenChatChars(line), maxBytes)
}

const CANCELLED: ComposerStep = {
  state: { kind: 'idle' },
  effects: [{ kind: 'notice', message: BOARD_TEXT.cancelled }],
  consumed: true,
}

function onBoardLine(state: BoardComposerState, line: string): ComposerStep {
  if (state.stage === 'title') {
    const title = normalize(line, BOARD_TITLE_MAX_BYTES)
    if (title === '') return CANCELLED
    return {
      state: { kind: 'board', stage: 'body', title, lines: [] },
      effects: [
        {
          kind: 'notice',
          message: `${BOARD_TEXT.composeGuide}\n${BOARD_TEXT.composeCancelGuide}`,
        },
      ],
      consumed: true,
    }
  }
  if (line.startsWith('!!')) return CANCELLED
  if (line.startsWith('.')) {
    return {
      state: { kind: 'idle' },
      effects: [
        {
          kind: 'send',
          command: { type: 'board:post', title: state.title, lines: [...state.lines] },
        },
      ],
      consumed: true,
    }
  }
  if (state.lines.length >= BOARD_MAX_LINES) {
    return { state, effects: [{ kind: 'notice', message: BOARD_TEXT.tooLong }], consumed: true }
  }
  return {
    state: { ...state, lines: [...state.lines, normalize(line, BOARD_LINE_MAX_BYTES)] },
    effects: [],
    consumed: true,
  }
}

export const boardComposerBranch: ComposerBranch<BoardComposerState> = {
  onLine: onBoardLine,
  // 제목 단계는 "제목: "(board.c:249), 본문 단계는 "%3ld: "(board.c:270·317, 1부터).
  prompt: (state) =>
    state.stage === 'title'
      ? BOARD_TEXT.titlePrompt
      : `${String(state.lines.length + 1).padStart(3, ' ')}: `,
  // 포트 문구 — 단계와 줄 수 표시.
  hint: (state) =>
    state.stage === 'title'
      ? '게시물 제목을 쓰는 중'
      : `게시물을 쓰는 중 (${state.lines.length}/${BOARD_MAX_LINES}줄)`,
}
