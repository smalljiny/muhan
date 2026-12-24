// composer 투표 갈래(vote-booth-ballot 스펙 §3.7·D14·D15·D20). 원본은 command11.c vote_cmnd(:252-388)의
// PREADI 줄 대화다.
// - 이미 투표했으면 바꿀지 먼저 묻는다. 첫 글자가 y·Y가 아니면 중단한다. y여도 기존 투표는 지우지 않는다(D15).
// - 문항마다 줄의 첫 글자만 본다(대소문자 무관). 선택 글자가 아니면 재질문 없이 중단한다.
// - 마지막 문항 뒤 모은 선택을 `vote:cast` 하나로 보낸다.
// - 1번 문항은 로그에도 나오고, 2번부터는 hint로만 보인다(D20).
// composer.ts와 composerState.ts를 import하지 않는다(순환 의존) — 결과 모양은 composer.ts의 갈래 표가 `ComposerBranch`로 검사한다.
import {
  VOTE_CHOICES,
  VOTE_TEXT,
  type VoteCastCommand,
  type VoteComposingEvent,
} from 'shared/protocol'

interface VoteComposerBase {
  readonly kind: 'vote'
  readonly revision: number
  readonly questions: readonly string[]
}

type VoteChangeState = VoteComposerBase & { readonly stage: 'change' }
type VoteChooseState = VoteComposerBase & {
  readonly stage: 'choose'
  /** 지금 묻는 문항의 0 기반 순번. */
  readonly index: number
  /** 앞 문항까지 모은 선택(대문자). */
  readonly choices: string
}

export type VoteComposerState = VoteChangeState | VoteChooseState

type VoteEffect =
  | { readonly kind: 'send'; readonly command: VoteCastCommand }
  | { readonly kind: 'notice'; readonly message: string }

interface VoteStep {
  readonly state: VoteComposerState | { readonly kind: 'idle' }
  readonly effects: readonly VoteEffect[]
  readonly consumed: true
}

function firstQuestion({ revision, questions }: VoteComposerBase): VoteChooseState {
  return { kind: 'vote', stage: 'choose', revision, questions, index: 0, choices: '' }
}

/** 투표 갈래 시작 상태 — 이미 투표했으면 바꾸기 확인, 아니면 1번 문항. */
export function startVoteComposer(event: VoteComposingEvent): VoteComposerState {
  const base: VoteComposerBase = {
    kind: 'vote',
    revision: event.revision,
    questions: event.questions,
  }
  return event.alreadyVoted ? { ...base, stage: 'change' } : firstQuestion(base)
}

/** 줄의 첫 글자가 가리키는 선택(대문자). 선택 글자가 아니면 undefined(원본 `low(str[0])` 판정, :326-327). */
function choiceOf(line: string): string | undefined {
  const first = line.charAt(0)
  return [...VOTE_CHOICES].find((choice) => choice === first || choice.toLowerCase() === first)
}

function advance(state: VoteComposerState): VoteStep {
  return { state, effects: [], consumed: true }
}

/** 중단하든 보내든 effect 하나를 내고 idle로 끝난다. */
function finish(effect: VoteEffect): VoteStep {
  return { state: { kind: 'idle' }, effects: [effect], consumed: true }
}

function onChooseLine(state: VoteChooseState, line: string): VoteStep {
  const choice = choiceOf(line)
  if (choice === undefined) return finish({ kind: 'notice', message: VOTE_TEXT.invalidChoice })
  const choices = state.choices + choice
  const index = state.index + 1
  if (index < state.questions.length) return advance({ ...state, index, choices })
  return finish({ kind: 'send', command: { type: 'vote:cast', revision: state.revision, choices } })
}

function onVoteLine(state: VoteComposerState, line: string): VoteStep {
  if (state.stage === 'choose') return onChooseLine(state, line)
  if (/^y/i.test(line)) return advance(firstQuestion(state))
  return finish({ kind: 'notice', message: VOTE_TEXT.aborted })
}

export const voteComposerBranch = {
  onLine: onVoteLine,
  prompt: (state: VoteComposerState): string =>
    state.stage === 'change' ? VOTE_TEXT.changePrompt : VOTE_TEXT.choicePrompt,
  hint: (state: VoteComposerState): string =>
    state.stage === 'change' ? '' : (state.questions[state.index] ?? ''),
}
