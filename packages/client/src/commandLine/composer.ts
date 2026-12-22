// 여러 줄 입력을 모으는 composer 순수 상태기계(post-office-mail 계획 Story 8 T8.2, 스펙 §3.6·D6, OQ4·OQ5).
// 서버의 쓰기 허락 이벤트가 갈래를 열고, 갈래 처리기가 입력란 줄을 모아 확정 명령을 effect로 낸다.
// React·소켓·타이머에 기대지 않는다 — 이벤트 로그 구독·초기화 시점·입력란 연결은 훅(useComposer) 몫이다.
//
// 3b(room-bulletin-boards)가 더할 자리:
// - `ComposerState` 합집합에 `BoardComposerState`를 더한다.
// - `COMPOSER_START_TABLE`에 `'board:composing'` 행 하나를 더한다(키가 곧 `ComposerStartType`).
// - `COMPOSER_BRANCHES`에 `board` 갈래 하나를 더하고 처리기는 새 `composerBoard.ts`에 둔다.
// 공통 규칙(모든 갈래):
// - 새 시작 이벤트는 진행 중인 갈래를 덮는다(모은 줄은 버린다).
// - 확정 명령을 보내는 순간 idle이 된다. 서버 거부 때 초안은 되살리지 않는다(OQ4).
// - 세션 단계·연결 변화에 따른 초기화(`resetComposer`), 별칭 확장·명령 대기열 우회는 훅이 맡는다.
// 대장간(smithy-forge-commands)은 `forge:composing` 행과 `forge` 갈래를 `board` 행 뒤에 더하고 처리기는 `composerForge.ts`에 둔다.
// 직업전환(class-change-command)은 시작 행과 `classChange` 갈래를 `forge` 행 뒤에 더하고 처리기는 `composerClassChange.ts`에 둔다.
// 투표(vote-booth-ballot)는 `vote:composing` 행과 `vote` 갈래를 `classChange` 행 뒤에 더하고 처리기는 `composerVote.ts`에 둔다.
// 패거리(family-guild-membership)는 `family:composing` 행과 `family` 갈래를 `vote` 행 뒤에 더하고 처리기는 `composerFamily.ts`에 둔다.

import type { ClientCommand, ServerEvent } from 'shared/protocol'
import { mailComposerBranch, startMailComposer, type MailComposerState } from './composerMail.js'
import {
  boardComposerBranch,
  startBoardComposer,
  type BoardComposerState,
} from './composerBoard.js'
import {
  forgeComposerBranch,
  startForgeComposer,
  type ForgeComposerState,
} from './composerForge.js'
import {
  classChangeComposerBranch,
  startClassChangeComposer,
  type ClassChangeComposerState,
} from './composerClassChange.js'
import { startVoteComposer, voteComposerBranch, type VoteComposerState } from './composerVote.js'
import { familyComposerBranch, startFamilyComposer, type FamilyComposerState } from './composerFamily.js'

export type { MailComposerState } from './composerMail.js'
export type { BoardComposerState } from './composerBoard.js'
export type { ForgeComposerState } from './composerForge.js'
export type { ClassChangeComposerState } from './composerClassChange.js'
export type { VoteComposerState } from './composerVote.js'
export type { FamilyComposerState } from './composerFamily.js'

export type ComposerState = { readonly kind: 'idle' } | MailComposerState | BoardComposerState | ForgeComposerState | ClassChangeComposerState | VoteComposerState | FamilyComposerState

export type ComposerEffect =
  | { readonly kind: 'send'; readonly command: ClientCommand }
  | { readonly kind: 'notice'; readonly message: string }

/** 줄 하나를 넣은 결과. `consumed`가 false면 composer가 줄을 받지 않았다(idle). */
export interface ComposerStep {
  readonly state: ComposerState
  readonly effects: readonly ComposerEffect[]
  readonly consumed: boolean
}

/** 갈래 처리기 — 줄 처리, 입력란 자리표시, 상태 힌트. */
export interface ComposerBranch<S> {
  onLine(state: S, line: string): ComposerStep
  prompt(state: S): string
  hint(state: S): string
}

type ActiveComposerState = Exclude<ComposerState, { kind: 'idle' }>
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

/** 갈래 종류 → 처리기. */
export const COMPOSER_BRANCHES: {
  readonly [K in ActiveComposerState['kind']]: ComposerBranch<
    Extract<ActiveComposerState, { kind: K }>
  >
} = {
  mail: mailComposerBranch,
  board: boardComposerBranch,
  forge: forgeComposerBranch,
  classChange: classChangeComposerBranch,
  vote: voteComposerBranch,
  family: familyComposerBranch,
}

const IDLE: ComposerState = { kind: 'idle' }

function isStartType(type: string): type is ComposerStartType {
  return Object.hasOwn(COMPOSER_START_TABLE, type)
}

function branchOf(state: ActiveComposerState): ComposerBranch<ActiveComposerState> {
  // 갈래 표는 kind로 정확히 짝지어져 있다. 갈래가 둘이어도 합집합 인덱싱이 반환 타입에
  // 그대로 맞아 단언 없이 돌려준다.
  return COMPOSER_BRANCHES[state.kind]
}

/** 시작 이벤트면 새 갈래 상태를, 아니면 같은 참조를 돌려준다. */
export function startComposer(state: ComposerState, event: ServerEvent): ComposerState {
  if (!isStartType(event.type)) return state
  const start = COMPOSER_START_TABLE[event.type] as (event: ServerEvent) => ComposerState
  return start(event)
}

/** 입력란 한 줄을 갈래 처리기에 넣는다. idle이면 받지 않는다. */
export function feedLine(state: ComposerState, line: string): ComposerStep {
  if (state.kind === 'idle') return { state, effects: [], consumed: false }
  return branchOf(state).onLine(state, line)
}

/** 입력란 자리표시. idle이면 빈 문자열. */
export function composerPrompt(state: ComposerState): string {
  return state.kind === 'idle' ? '' : branchOf(state).prompt(state)
}

/** 상태 힌트(받는 사람·줄 수 등). idle이면 빈 문자열. */
export function composerHint(state: ComposerState): string {
  return state.kind === 'idle' ? '' : branchOf(state).hint(state)
}

/** 모은 줄을 버리고 idle로 돌아간다. */
export function resetComposer(): ComposerState {
  return IDLE
}
