// 결혼·이혼·사랑말 입력란 해석 property(marriage-commands 스펙 §3.10) — 동사가 셋 중 하나인 줄은 무엇이 와도
// 로컬 거부 문구이거나 clientCommandSchema를 통과하는 그 동사의 명령이다(bad_payload 없음).
// 재현: `FC_SEED=<n> pnpm --filter client exec vitest run <이 파일>`.
import fc from 'fast-check'
import { CHAT_TEXT_MAX, clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { interpretCommandLine } from './interpretCommandLine.js'

const RANDOM_RUNS = 1000
// 결혼 대상의 와이어 상한(marriageMarryCommandSchema)
const NAME_MAX = 40
const NOT_FOUND = '그런 사람을 찾을 수가 없군요.'
const TOO_LONG = '너무 깁니다.'

const VERBS = {
  결혼: { type: 'marriage:marry', reject: NOT_FOUND },
  이혼: { type: 'marriage:divorce', reject: null },
  사랑말: { type: 'marriage:say', reject: TOO_LONG },
} as const
type Verb = keyof typeof VERBS

const word = fc.oneof(
  fc.constantFrom('가람', 'Bob', '0', '2', '-1', '100', '#', '\t', '\u200b'),
  fc.string({ unit: 'binary', maxLength: NAME_MAX + 5, size: 'max' }),
)
const head = fc.oneof(
  { weight: 4, arbitrary: fc.array(word, { maxLength: 9 }).map((words) => words.join(' ')) },
  {
    weight: 1,
    arbitrary: fc.integer({ min: NAME_MAX - 1, max: NAME_MAX + 1 }).map((n) => '😀'.repeat(n)),
  },
  {
    weight: 1,
    arbitrary: fc
      .integer({ min: CHAT_TEXT_MAX - 1, max: CHAT_TEXT_MAX + 1 })
      .map((n) => '가'.repeat(n)),
  },
)
const verbArb = fc.constantFrom<Verb>('결혼', '이혼', '사랑말')

describe('interpretMarriageCommand property', () => {
  it('세 동사의 줄은 로컬 거부이거나 스키마를 통과하는 그 동사의 명령이다', () => {
    const seed = resolveSeed()
    const seen = { marry: 0, divorce: 0, say: 0, notFound: 0, tooLong: 0 }
    const examples: Array<[string, Verb]> = [
      ['가람', '결혼'],
      ['가람', '이혼'],
      ['안녕', '사랑말'],
      ['가'.repeat(NAME_MAX + 1), '결혼'],
      ['가'.repeat(CHAT_TEXT_MAX + 1), '사랑말'],
    ]
    fc.assert(
      fc.property(head, verbArb, (text, verb) => {
        // `!`로 시작하는 줄은 직전 명령 반복이라 동사 해석에 오지 않는다.
        fc.pre(!text.startsWith('!'))
        const result = interpretCommandLine(`${text} ${verb}`)
        const expected = VERBS[verb]
        if (result.kind === 'reject') {
          expect(result.message).toBe(expected.reject)
          if (verb === '결혼') seen.notFound += 1
          else seen.tooLong += 1
          return
        }
        if (result.kind !== 'command') throw new Error(`${result.kind}가 나왔다`)
        expect(result.command.type).toBe(expected.type)
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        if (verb === '결혼') seen.marry += 1
        else if (verb === '이혼') seen.divorce += 1
        else seen.say += 1
      }),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expectAllSeen(seen, seed)
  })

  // 세 동사의 접두 전수. `사`는 물건 사기, `이`는 이야기가 원본 표에서 먼저다.
  it.each([
    ['결', { type: 'marriage:marry', target: '' }],
    ['결혼', { type: 'marriage:marry', target: '' }],
    ['사랑', { type: 'marriage:say', text: '' }],
    ['사랑말', { type: 'marriage:say', text: '' }],
    ['이혼', { type: 'marriage:divorce' }],
  ])('접두 %j는 결혼 묶음의 명령으로 풀린다', (line, command) => {
    expect(interpretCommandLine(line)).toEqual({ kind: 'command', command })
  })

  it('한 글자 사·이는 물건 사기와 이야기로 풀린다', () => {
    expect(interpretCommandLine('사')).toMatchObject({
      command: { type: 'item:shop', action: 'buy' },
    })
    expect(interpretCommandLine('이')).toEqual({
      kind: 'reject',
      message: '누구에게 말을 전하시려구요?',
    })
  })
})
