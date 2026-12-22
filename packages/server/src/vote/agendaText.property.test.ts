import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { VOTE_QUESTION_MAX, VOTE_QUESTION_TEXT_MAX } from 'shared'
import { resolvePropertySeed } from '../bank/bankGoldCoordinator.testutil.js'
import { parseAgendaText } from './agendaText.js'

/**
 * 안건 텍스트 해석 property(vote-booth-ballot 스펙 §3.11).
 *
 * 카운터마다 경로를 확실히 밟는 지정 시나리오를 `examples`로 넣고 seed를 메시지에 남긴다
 * (docs/specs/property-testing.md "CI 비-vacuity 카운터"). 재현:
 * `FC_SEED=<n> pnpm --filter server exec vitest run src/vote/agendaText.property.test.ts`.
 */

const RANDOM_RUNS = 300

/** 제어 문자가 아닌 문자 하나 — 공백·탭·한글·서로게이트 쌍이 자주 나온다. */
const questionCharArb = fc.oneof(
  fc.constantFrom(' ', '\t', '가', '😀', '\u2028', '\uFEFF', '7'),
  // eslint-disable-next-line no-control-regex -- 해석기가 거부하는 제어 문자를 생성기에서 뺀다
  fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }).filter((c) => !/[\0-\x1f\x7f]/.test(c)),
)

/** 해석기가 받는 문항 — 1~500자, 비공백 포함. */
const questionArb = fc
  .array(questionCharArb, { minLength: 1, maxLength: VOTE_QUESTION_TEXT_MAX, size: 'medium' })
  .map((chars) => chars.join(''))
  .filter((text) => text.length <= VOTE_QUESTION_TEXT_MAX && text.trim() !== '')

const questionsArb = fc.array(questionArb, {
  minLength: 1,
  maxLength: VOTE_QUESTION_MAX,
  size: 'medium',
})

function expectAllSeen(stats: Readonly<Record<string, number>>, seed: number): void {
  for (const [name, count] of Object.entries(stats)) {
    expect(count, `${name} seed=${String(seed)}`).toBeGreaterThanOrEqual(1)
  }
}

describe('parseAgendaText (property)', () => {
  it('원본 형식으로 쓴 임의 문항 목록을 해석하면 같은 목록이고 경고가 없다(왕복)', () => {
    const stats = { lf: 0, crlf: 0, maxQuestions: 0, maxLength: 0, outerSpace: 0 }
    const examples: Array<[string[], '\n' | '\r\n']> = [
      [Array.from({ length: VOTE_QUESTION_MAX }, () => '문항'), '\n'],
      [['가'.repeat(VOTE_QUESTION_TEXT_MAX), '  앞뒤 공백 '], '\r\n'],
    ]
    const seed = resolvePropertySeed()
    fc.assert(
      fc.property(questionsArb, fc.constantFrom('\n', '\r\n'), (questions, eol) => {
        const text = [String(questions.length), ...questions, ''].join(eol)

        expect(parseAgendaText(text)).toEqual({ ok: true, questions, warnings: [] })

        stats[eol === '\n' ? 'lf' : 'crlf'] += 1
        if (questions.length === VOTE_QUESTION_MAX) stats.maxQuestions += 1
        if (questions.some((q) => q.length === VOTE_QUESTION_TEXT_MAX)) stats.maxLength += 1
        if (questions.some((q) => q !== q.trim())) stats.outerSpace += 1
      }),
      { numRuns: RANDOM_RUNS + examples.length, seed, examples },
    )
    expectAllSeen(stats, seed)
  })

  it('임의 문자열에 던지지 않고, 성공하면 문항이 저장 한도 안이다', () => {
    const stats = { accepted: 0, warned: 0, rejected: 0 }
    const examples: Array<[string]> = [['1\n첫째'], ['3 무사\n첫째'], ['']]
    // 자유 문자열만으로는 머리 줄을 거의 못 지나므로 숫자 머리를 붙인 텍스트를 섞는다.
    const freeText = fc.string({ unit: 'binary' })
    const headed = fc
      .tuple(fc.integer({ min: -2, max: 120 }), fc.array(freeText, { maxLength: 90 }))
      .map(([count, lines]) => [String(count), ...lines].join('\n'))
    const seed = resolvePropertySeed()
    fc.assert(
      fc.property(fc.oneof(freeText, headed), (text) => {
        const result = parseAgendaText(text)

        if (!result.ok) {
          expect(result.error).not.toBe('')
          stats.rejected += 1
          return
        }
        expect(result.questions.length).toBeGreaterThanOrEqual(1)
        expect(result.questions.length).toBeLessThanOrEqual(VOTE_QUESTION_MAX)
        for (const question of result.questions) {
          expect(question.trim()).not.toBe('')
          expect(question.length).toBeLessThanOrEqual(VOTE_QUESTION_TEXT_MAX)
        }
        stats[result.warnings.length === 0 ? 'accepted' : 'warned'] += 1
      }),
      { numRuns: RANDOM_RUNS + examples.length, seed, examples },
    )
    expectAllSeen(stats, seed)
  })
})
