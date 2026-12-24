// composer 투표 갈래 전이 표 테스트(vote-booth-ballot 스펙 §3.7·§3.11, D14·D15·D20).
// 원본은 command11.c vote_cmnd(:252-388). 기대 문자열은 리터럴로 적는다 — 구현 상수(VOTE_TEXT)를
// import해 기대값을 만들지 않는다.
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { composerHint, composerPrompt, feedLine, startComposer } from './composer.js'
import type { ComposerEffect, ComposerState } from './composerState.js'
import type { VoteComposerState } from './composerVote.js'

// command11.c:291
const CHANGE_PROMPT = '당신의 선택을 바꾸시겠습니까? (y/n): '
// command11.c:281·313·360
const CHOICE_PROMPT = '당신의 선택은? : '
// command11.c:320
const ABORTED: ComposerEffect = { kind: 'notice', message: '중단합니다.' }
// command11.c:328
const INVALID_CHOICE: ComposerEffect = {
  kind: 'notice',
  message: '잘못된 선택입니다. 중단합니다.',
}

const IDLE: ComposerState = { kind: 'idle' }
const REVISION = 2
const QUESTIONS = ['1. 첫째 문항', '2.  둘째 문항', '3. 셋째 문항']

function start(alreadyVoted: boolean, questions: string[] = QUESTIONS): ComposerState {
  return startComposer(IDLE, {
    type: 'vote:composing',
    revision: REVISION,
    questions,
    alreadyVoted,
  })
}

function choose(index: number, choices: string): VoteComposerState {
  return {
    kind: 'vote',
    stage: 'choose',
    revision: REVISION,
    questions: QUESTIONS,
    index,
    choices,
  }
}

/** 줄을 차례로 넣어 마지막 상태와 모든 effect를 돌려준다. */
function feedAll(
  state: ComposerState,
  lines: readonly string[],
): { state: ComposerState; effects: readonly ComposerEffect[] } {
  return lines.reduce<{ state: ComposerState; effects: readonly ComposerEffect[] }>(
    (acc, line) => {
      const step = feedLine(acc.state, line)
      return { state: step.state, effects: [...acc.effects, ...step.effects] }
    },
    { state, effects: [] },
  )
}

describe('composer 투표 갈래 — 시작', () => {
  it('T8 투표한 적 없으면 1번 문항 선택부터 (command11.c:266-287)', () => {
    const state = start(false)
    expect(state).toEqual(choose(0, ''))
    expect(composerPrompt(state)).toBe(CHOICE_PROMPT)
    expect(composerHint(state)).toBe('1. 첫째 문항')
  })

  it('T9 이미 투표했으면 y/n부터, 힌트는 비었다 (command11.c:288-296)', () => {
    const state = start(true)
    expect(state).toEqual({
      kind: 'vote',
      stage: 'change',
      revision: REVISION,
      questions: QUESTIONS,
    })
    expect(composerPrompt(state)).toBe(CHANGE_PROMPT)
    expect(composerHint(state)).toBe('')
  })
})

describe('composer 투표 갈래 — 다시 열기', () => {
  it('진행 중 새 안건으로 다시 열리면 모은 선택을 버리고 새 revision의 1번 문항부터 묻는다', () => {
    const { state } = feedAll(start(false), ['a'])
    expect(state).toEqual(choose(1, 'A'))

    const reopened = startComposer(state, {
      type: 'vote:composing',
      revision: REVISION + 1,
      questions: QUESTIONS,
      alreadyVoted: false,
    })

    expect(reopened).toEqual({ ...choose(0, ''), revision: REVISION + 1 })
  })
})

describe('composer 투표 갈래 — 바꾸기 확인', () => {
  it.each(['y', 'Y', 'yes'])(
    'T10 %j → 1번 문항 선택, effect 없음 (command11.c:297-317)',
    (line) => {
      const step = feedLine(start(true), line)
      expect(step).toEqual({ state: choose(0, ''), effects: [], consumed: true })
    },
  )

  it.each(['n', '', ' y'])('T11 %j → 중단 (command11.c:318-323)', (line) => {
    const step = feedLine(start(true), line)
    expect(step).toEqual({ state: IDLE, effects: [ABORTED], consumed: true })
  })
})

describe('composer 투표 갈래 — 문항 선택', () => {
  it.each(['h', 'H', '', ' a', 'ａ', '1'])(
    'T12 %j → 잘못된 선택으로 중단, 송신 없음 (command11.c:326-331)',
    (line) => {
      const step = feedLine(start(false), line)
      expect(step).toEqual({ state: IDLE, effects: [INVALID_CHOICE], consumed: true })
    },
  )

  it('앞 문항이 유효해도 뒤 문항이 잘못되면 송신 없이 중단한다 (command11.c:326-331)', () => {
    const { state, effects } = feedAll(start(false), ['a', 'b', 'z'])
    expect(state).toEqual(IDLE)
    expect(effects).toEqual([INVALID_CHOICE])
  })

  it('유효한 선택은 대문자로 쌓고 다음 문항을 힌트로 보인다 (command11.c:332-363, D20)', () => {
    const second = feedLine(start(false), 'a아무말')
    expect(second).toEqual({ state: choose(1, 'A'), effects: [], consumed: true })
    expect(composerPrompt(second.state)).toBe(CHOICE_PROMPT)
    expect(composerHint(second.state)).toBe('2.  둘째 문항')

    const third = feedLine(second.state, 'B')
    expect(third.state).toEqual(choose(2, 'AB'))
    expect(composerHint(third.state)).toBe('3. 셋째 문항')
  })

  it('T13 마지막 문항 뒤 확정 명령 하나를 보낸다 (command11.c:332-337)', () => {
    const { state, effects } = feedAll(start(false), ['a', 'B', 'g'])
    expect(state).toEqual(IDLE)
    expect(effects).toEqual([
      { kind: 'send', command: { type: 'vote:cast', revision: REVISION, choices: 'ABG' } },
    ])
  })

  it('T16 y 뒤 잘못된 선택으로 중단하면 아무 명령도 보내지 않는다 (command11.c:300, D15)', () => {
    const { state, effects } = feedAll(start(true), ['y', 'z'])
    expect(state).toEqual(IDLE)
    expect(effects).toEqual([INVALID_CHOICE])
  })

  it('T23 79문항을 모두 묻고 79자를 한 번에 보낸다 (command11.c:242)', () => {
    const questions = Array.from({ length: 79 }, (_, i) => `${String(i + 1)}번 문항`)
    let state = start(false, questions)
    const hints: string[] = []
    const effects: ComposerEffect[] = []
    for (let i = 0; i < 79; i += 1) {
      hints.push(composerHint(state))
      const step = feedLine(state, 'c')
      effects.push(...step.effects)
      state = step.state
    }
    expect(hints).toEqual(questions)
    expect(state).toEqual(IDLE)
    const command = { type: 'vote:cast', revision: REVISION, choices: 'C'.repeat(79) }
    expect(effects).toEqual([{ kind: 'send', command }])
    expect(clientCommandSchema.safeParse(command).success).toBe(true)
  })
})
