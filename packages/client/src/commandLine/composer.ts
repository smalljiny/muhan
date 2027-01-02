// 이벤트로 열리는 글쓰기와 대화의 순수 상태기계(post-office-mail 스펙 §3.6·D6, web-client-compose-box 스펙 §3.1).
// 서버의 쓰기 허락 이벤트가 상태를 열고, 확정 명령과 안내를 effect로 낸다.
// React·소켓·타이머에 기대지 않는다 — 이벤트 로그 구독·초기화 시점·입력란 연결은 훅(useComposer) 몫이다.
//
// 상태는 두 가지다.
// - 초안(mail·board): 쓰는 글은 글쓰기 칸이 들고, 상태는 종류와 받는 사람만 갖는다. sendDraft나 cancelDraft로
//   끝내고 한 줄 입력(feedLine)은 받지 않는다.
// - 한 줄씩 받는 갈래(forge·classChange·vote·family): `COMPOSER_BRANCHES`의 처리기가 입력란 줄을 받는다.
//   새 갈래는 `ComposerState`(composerState.ts)에 상태를, `COMPOSER_START_TABLE`과 `COMPOSER_BRANCHES`에 행
//   하나씩을 더하고 처리기는 저마다의 파일에 둔다.
// 공통 규칙:
// - 새 시작 이벤트는 진행 중인 상태를 덮는다(쓰던 것은 버린다). 게시글을 쓰는 중에 또 온 `board:composing`만 무시한다.
//   `써`를 거듭 눌러 늦게 온 허락이 쓰던 글을 지우지 않게 한다.
// - 확정 명령을 보내는 순간 idle이 된다. 서버 거부 때 초안은 되살리지 않는다(OQ4).
// - 세션 단계·연결 변화에 따른 초기화(`resetComposer`), 별칭 확장·명령 대기열 우회는 훅이 맡는다.

import type { ClientCommand, ServerEvent } from 'shared/protocol'
import { draftProblem, draftTitle, type Draft } from './composeDraft.js'
import { MAIL_CANCELLED, mailSendCommand, startMailComposer } from './composerMail.js'
import { BOARD_CANCELLED, boardPostCommand, startBoardComposer } from './composerBoard.js'
import { forgeComposerBranch, startForgeComposer } from './composerForge.js'
import { classChangeComposerBranch, startClassChangeComposer } from './composerClassChange.js'
import { startVoteComposer, voteComposerBranch } from './composerVote.js'
import { familyComposerBranch, startFamilyComposer } from './composerFamily.js'
import type {
  ComposerBranch,
  ComposerEffect,
  ComposerState,
  ComposerStep,
  DraftComposerState,
} from './composerState.js'

type LineComposerState = Exclude<ComposerState, { kind: 'idle' } | DraftComposerState>
type ComposerStartType = 'mail:composing' | 'board:composing' | 'forge:composing' | 'progress:classChangeComposing' | 'vote:composing' | 'family:composing'

/** 시작 이벤트 → 갈래 시작 상태. */
export const COMPOSER_START_TABLE: {
  readonly [T in ComposerStartType]: (event: Extract<ServerEvent, { type: T }>) => ComposerState
} = {
  'mail:composing': (event) => startMailComposer(event.recipient),
  'board:composing': () => startBoardComposer(),
  'forge:composing': (event) => startForgeComposer(event.variant, event.classBarred),
  'progress:classChangeComposing': () => startClassChangeComposer(),
  'vote:composing': (event) => startVoteComposer(event),
  'family:composing': (event) => startFamilyComposer(event),
}

/** 한 줄씩 받는 갈래의 종류 → 처리기. */
export const COMPOSER_BRANCHES: {
  readonly [K in LineComposerState['kind']]: ComposerBranch<Extract<LineComposerState, { kind: K }>>
} = {
  forge: forgeComposerBranch,
  classChange: classChangeComposerBranch,
  vote: voteComposerBranch,
  family: familyComposerBranch,
}

const IDLE: ComposerState = { kind: 'idle' }

function isStartType(type: string): type is ComposerStartType {
  return Object.hasOwn(COMPOSER_START_TABLE, type)
}

export function isDraftState(state: ComposerState): state is DraftComposerState {
  return state.kind === 'mail' || state.kind === 'board'
}

function isLineState(state: ComposerState): state is LineComposerState {
  return state.kind !== 'idle' && !isDraftState(state)
}

function ignored(state: ComposerState): ComposerStep {
  return { state, effects: [], consumed: false }
}

function finished(effect: ComposerEffect): ComposerStep {
  return { state: IDLE, effects: [effect], consumed: true }
}

function branchOf(state: LineComposerState): ComposerBranch<LineComposerState> {
  // 갈래 표는 kind로 정확히 짝지어져 있다. 갈래가 둘이어도 합집합 인덱싱이 반환 타입에
  // 그대로 맞아 단언 없이 돌려준다.
  return COMPOSER_BRANCHES[state.kind]
}

/** 시작 이벤트면 새 갈래 상태를, 아니면 같은 참조를 돌려준다. 게시글을 쓰는 중에 또 온 게시글 허락도 같은 참조다. */
export function startComposer(state: ComposerState, event: ServerEvent): ComposerState {
  if (!isStartType(event.type)) return state
  if (state.kind === 'board' && event.type === 'board:composing') return state
  const start = COMPOSER_START_TABLE[event.type] as (event: ServerEvent) => ComposerState
  return start(event)
}

/** 입력란 한 줄을 갈래 처리기에 넣는다. idle이거나 초안이면 받지 않는다. */
export function feedLine(state: ComposerState, line: string): ComposerStep {
  return isLineState(state) ? branchOf(state).onLine(state, line) : ignored(state)
}

/** 초안을 보낼 명령. 종류가 다르면 null이다. */
function draftCommand(state: ComposerState, draft: Draft): ClientCommand | null {
  if (state.kind === 'mail' && draft.kind === 'mail') {
    return mailSendCommand(state.recipient, draft.lines)
  }
  if (state.kind === 'board' && draft.kind === 'board') {
    return boardPostCommand(draftTitle(draft.title), draft.lines)
  }
  return null
}

/** 초안을 보내고 끝낸다. 보낼 수 없는 글이거나 열린 초안이 아니면 그대로 둔다. */
export function sendDraft(state: ComposerState, draft: Draft): ComposerStep {
  const command = draftProblem(draft) === null ? draftCommand(state, draft) : null
  return command === null ? ignored(state) : finished({ kind: 'send', command })
}

/** 초안을 버리고 로그에 남길 말을 낸다. 열린 초안이 없으면 그대로 둔다. */
export function cancelDraft(state: ComposerState): ComposerStep {
  if (!isDraftState(state)) return ignored(state)
  return finished({
    kind: 'log',
    message: state.kind === 'mail' ? MAIL_CANCELLED : BOARD_CANCELLED,
  })
}

/** 입력란 자리표시. idle이거나 초안이면 빈 문자열. */
export function composerPrompt(state: ComposerState): string {
  return isLineState(state) ? branchOf(state).prompt(state) : ''
}

/** 상태 힌트(단계 질문·줄 수 등). idle이거나 초안이면 빈 문자열. */
export function composerHint(state: ComposerState): string {
  return isLineState(state) ? branchOf(state).hint(state) : ''
}

/** 쓰던 것을 버리고 idle로 돌아간다. */
export function resetComposer(): ComposerState {
  return IDLE
}
