// 패거리말·패거리공지 입력란 해석 property(family-talk-news 스펙 §3.9) — 두 동사의 줄은 무엇이 와도
// 상한을 넘는 말의 로컬 거부이거나 clientCommandSchema를 통과하는 그 동사의 명령이다.
// 재현: `FC_SEED=<n> pnpm --filter client exec vitest run <이 파일>`.
import fc from 'fast-check'
import { CHAT_TEXT_MAX, clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { interpretCommandLine } from './interpretCommandLine.js'

const RANDOM_RUNS = 1000
const TOO_LONG = '너무 깁니다.'

const word = fc.oneof(
  fc.constantFrom('안녕', 'Bob', 'a', 'D', 'x', '0', '2', '-1', '#', '\t', '\u200b'),
  fc.string({ unit: 'binary', maxLength: 45, size: 'max' }),
)
const args = fc.array(word, { maxLength: 9 }).map((words) => words.join(' '))
// `!`로 시작하는 줄은 직전 명령 반복이라 동사 해석에 오지 않는다.
const notRepeat = (text: string): boolean => !text.startsWith('!')
const sayVerb = fc.constantFrom('패거리말', ']')

describe('패거리말·패거리공지 해석 property', () => {
  it('상한 안의 본문은 앞뒤 공백만 뗀 원문으로 스키마를 통과한다', () => {
    const body = fc
      .oneof(args, fc.string({ unit: 'binary', maxLength: CHAT_TEXT_MAX, size: 'max' }))
      .filter((text) => notRepeat(text) && text.length <= CHAT_TEXT_MAX)
    fc.assert(
      fc.property(body, sayVerb, (text, verb) => {
        const result = interpretCommandLine(`${text} ${verb}`)
        expect(result).toEqual({
          kind: 'command',
          command: { type: 'family:say', text: text.trim() },
        })
        if (result.kind !== 'command') return
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
      }),
      { seed: resolveSeed(), numRuns: RANDOM_RUNS },
    )
  })

  it('상한을 넘는 본문은 로컬에서 거부한다', () => {
    const over = fc.integer({ min: 1, max: 50 }).map((n) => '가'.repeat(CHAT_TEXT_MAX + n))
    fc.assert(
      fc.property(over, sayVerb, (text, verb) => {
        expect(interpretCommandLine(`${text} ${verb}`)).toEqual({
          kind: 'reject',
          message: TOO_LONG,
        })
      }),
      { seed: resolveSeed() },
    )
  })

  it('임의 인자의 패거리공지는 언제나 스키마를 통과하는 명령이다', () => {
    const seed = resolveSeed()
    const seen = { read: 0, write: 0, delete: 0, invalid: 0 }
    const examples: Array<[string]> = [[''], ['a'], ['d'], ['x']]
    fc.assert(
      fc.property(args.filter(notRepeat), (text) => {
        const result = interpretCommandLine(`${text} 패거리공지`)
        if (result.kind !== 'command') throw new Error(`${result.kind}가 나왔다`)
        if (result.command.type !== 'family:news')
          throw new Error(`${result.command.type}가 나왔다`)
        expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
        seen[result.command.action] += 1
      }),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expectAllSeen(seen, seed)
  })
})
