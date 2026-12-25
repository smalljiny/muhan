// composer 투표 갈래 property(vote-booth-ballot 스펙 §3.11) — 임의 문항 수(1~79)·임의 줄 열에서
// (a) send는 0 또는 1건, (b) send의 choices는 /^[A-G]+$/이고 길이가 문항 수, (c) send가 있으면 notice가 없다,
// (d) 모든 줄의 첫 글자가 [a-gA-G]이면 반드시 send. send의 명령은 clientCommandSchema를 통과한다.
// 경로마다 지정 시나리오를 examples로 넣고 seed를 메시지에 남긴다(docs/specs/property-testing.md
// "CI 비-vacuity 카운터"). 재현: `FC_SEED=<n> pnpm --filter client exec vitest run <이 파일>`.
import fc from 'fast-check'
import { VOTE_QUESTION_MAX, clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { feedLine, startComposer } from './composer.js'
import type { ComposerEffect, ComposerState } from './composerState.js'

const RANDOM_RUNS = 500

const validLineArb = fc
  .tuple(fc.constantFrom(...'abcdefgABCDEFG'), fc.string({ maxLength: 5 }))
  .map(([first, rest]) => first + rest)
// 판정 경계(빈 줄, 앞 공백, 전각, 범위 밖 글자)를 섞은 임의 줄.
const anyLineArb = fc.oneof(
  { weight: 6, arbitrary: validLineArb },
  { weight: 1, arbitrary: fc.constantFrom('', ' a', 'ａ', 'h', '1', 'y', 'Y', 'n') },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme', maxLength: 10 }) },
)
const questionCountArb = fc.oneof(
  fc.integer({ min: 1, max: 5 }),
  fc.integer({ min: 1, max: VOTE_QUESTION_MAX }),
)

/** 투표를 열고 갈래가 끝나거나 줄이 떨어질 때까지 넣는다. */
function run(count: number, alreadyVoted: boolean, lines: readonly string[]) {
  const questions = Array.from({ length: count }, (_, i) => `${String(i + 1)}번 문항`)
  let state: ComposerState = startComposer(
    { kind: 'idle' },
    { type: 'vote:composing', revision: 3, questions, alreadyVoted },
  )
  expect(state.kind).toBe('vote')
  const effects: ComposerEffect[] = []
  for (const line of lines) {
    const step = feedLine(state, line)
    expect(step.consumed).toBe(state.kind !== 'idle')
    effects.push(...step.effects)
    state = step.state
  }
  const sends = effects.filter((effect) => effect.kind === 'send')
  const messages = effects.filter((effect) => effect.kind === 'notice')
  return { state, sends, messages }
}

function expectCast(send: Extract<ComposerEffect, { kind: 'send' }>, count: number): string {
  const { command } = send
  if (command.type !== 'vote:cast') throw new Error('vote:cast expected')
  expect(command.revision).toBe(3)
  expect(command.choices).toMatch(/^[A-G]+$/)
  expect(command.choices).toHaveLength(count)
  expect(clientCommandSchema.safeParse(command).success).toBe(true)
  return command.choices
}

describe('composer 투표 갈래 property', () => {
  it('임의 줄 열에서 send는 많아야 하나이고, 있으면 문항 수만큼의 선택이며 notice가 없다', () => {
    const seed = resolveSeed()
    const seen = { sent: 0, aborted: 0, unfinished: 0, changed: 0 }
    const examples: Array<[number, boolean, string[]]> = [
      [2, false, ['a', 'G', 'b']],
      [2, false, ['a', 'h']],
      [3, false, ['a']],
      [1, true, ['y', 'c']],
    ]
    fc.assert(
      fc.property(
        questionCountArb,
        fc.boolean(),
        fc.array(anyLineArb, { maxLength: VOTE_QUESTION_MAX + 5 }),
        (count, alreadyVoted, lines) => {
          const { state, sends, messages } = run(count, alreadyVoted, lines)
          expect(sends.length + messages.length).toBeLessThanOrEqual(1)
          expect(state.kind).toBe(sends.length + messages.length === 1 ? 'idle' : 'vote')
          const [send] = sends
          if (send !== undefined) {
            expectCast(send, count)
            seen.sent += 1
            if (alreadyVoted) seen.changed += 1
          } else if (messages.length > 0) seen.aborted += 1
          else seen.unfinished += 1
        },
      ),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expectAllSeen(seen, seed)
  })

  it('모든 줄의 첫 글자가 a~g(대소문자)이면 반드시 그 선택을 보낸다', () => {
    const seed = resolveSeed()
    const seen = { single: 0, max: 0, changed: 0, lower: 0, upper: 0 }
    const examples: Array<[string[], boolean]> = [
      [['a'], false],
      [['G'], true],
      [Array.from({ length: VOTE_QUESTION_MAX }, () => 'b'), false],
    ]
    fc.assert(
      fc.property(
        fc.array(validLineArb, { minLength: 1, maxLength: VOTE_QUESTION_MAX }),
        fc.boolean(),
        (lines, alreadyVoted) => {
          const input = alreadyVoted ? ['y', ...lines] : lines
          const { state, sends, messages } = run(lines.length, alreadyVoted, input)
          expect(state).toEqual({ kind: 'idle' })
          expect(messages).toEqual([])
          expect(sends).toHaveLength(1)
          const [send] = sends
          if (send === undefined) throw new Error('send expected')
          const firsts = lines.map((line) => line.charAt(0)).join('')
          expect(expectCast(send, lines.length)).toBe(firsts.toUpperCase())
          if (lines.length === 1) seen.single += 1
          if (lines.length === VOTE_QUESTION_MAX) seen.max += 1
          if (alreadyVoted) seen.changed += 1
          if (/[a-g]/.test(firsts)) seen.lower += 1
          if (/[A-G]/.test(firsts)) seen.upper += 1
        },
      ),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expectAllSeen(seen, seed)
  })
})
