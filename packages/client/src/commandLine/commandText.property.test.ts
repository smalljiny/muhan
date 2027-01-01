// `<대상>` 글의 왕복 property(web-client-command-log 스펙 §3.3·§3.7) — 부를 수 있다고 판정한 글을 입력줄 해석기로
// 풀어 서버의 이름 찾기(matchTarget)에 넣으면 고른 대상이 나온다. 부를 수 없다는 판정은 hasReason이 든
// 까닭이 있을 때만 나온다. 테스트라 번들에 들지 않으므로 matchTarget은 루트 shared에서 가져온다.
import fc from 'fast-check'
import { matchTarget } from 'shared'
import { describe, expect, it } from 'vitest'

import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { callableTargetText, SKILL_VERBS, type CallableVerb } from './commandText.js'
import { interpretCommandLine } from './interpretCommandLine.js'

const SPELL = '회복'
const VERBS: readonly CallableVerb[] = [
  '공격',
  '대화',
  '주워',
  '버려',
  '벗어',
  '입어',
  '무장',
  '쥐어',
  '마셔',
  '읽어',
  '사용',
  '봐',
  '따라',
  '가',
  '주문',
  ...Object.values(SKILL_VERBS),
]

// 접두가 자주 겹치도록 작은 조각만 쓴다.
const word = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.string({ unit: fc.constantFrom('작', '은', '2'), minLength: 1, maxLength: 3 }),
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      '30',
      '모두',
      '모두의',
      '모든',
      '모든작',
      '백냥',
      '냥',
      '!작',
      'A작',
      '작#은',
      '작;은',
      '-2',
    ),
  },
)
const name = fc.array(word, { minLength: 1, maxLength: 3 }).map((words) => words.join(' '))
const pick = fc
  .array(name, { minLength: 1, maxLength: 8 })
  .chain((names) => fc.tuple(fc.constant(names), fc.nat({ max: names.length - 1 })))

/**
 * 첫 단어를 명령으로 부를 수 없는 까닭. 해석기는 숫자를 번호로, `#`을 공백으로 읽고 대문자를 소문자로 바꾼다.
 * 줄임말은 `;`에서 명령을 나눈다. 목록이 짧아 번호 상한은 여기 없다.
 */
function hasReason(verb: CallableVerb, first: string): boolean {
  if (/^-?\d+$/.test(first) || /[A-Z#;]/.test(first)) return true
  // 주문은 주문 이름이 줄 앞에 온다.
  if (first.startsWith('!')) return verb !== '주문'
  if (first === '모두') return ['주워', '버려', '벗어', '입어', '사용'].includes(verb)
  if (first.startsWith('모든')) return ['주워', '버려'].includes(verb)
  return first === '백냥' && verb === '버려'
}

/** 푼 명령의 대상 이름과 번호. */
function targetOf(text: string): { target: string; ordinal: number } {
  const result = interpretCommandLine(text)
  if (result.kind !== 'command') throw new Error(`명령이 아니다: ${text}`)
  const fields: Readonly<Record<string, unknown>> = result.command
  const target = fields.exit ?? fields.target
  const ordinal = fields.exitOrdinal ?? fields.ordinal ?? 1
  if (typeof target !== 'string' || typeof ordinal !== 'number') {
    throw new Error(`대상이 없다: ${text}`)
  }
  return { target, ordinal }
}

describe('callableTargetText properties', () => {
  it('부를 수 있는 글은 고른 대상을 찾고, 부를 수 없다는 판정에는 까닭이 있다', () => {
    const seed = resolveSeed()
    const seen = { callable: 0, ordinal: 0, uncallable: 0 }
    fc.assert(
      fc.property(pick, fc.constantFrom(...VERBS), ([names, index], verb) => {
        const text = callableTargetText(verb, names, index, verb === '주문' ? SPELL : undefined)
        const first = names[index]?.split(' ')[0] ?? ''
        expect(text === null).toBe(hasReason(verb, first))
        if (text === null) {
          seen.uncallable++
          return
        }
        seen.callable++
        const { target, ordinal } = targetOf(text)
        if (ordinal >= 2) seen.ordinal++
        // 이름이 같은 대상이 있어 객체로 견준다.
        const candidates = names.map((candidate) => ({ name: candidate }))
        expect(matchTarget(candidates, target, ordinal)).toBe(candidates[index])
      }),
      { numRuns: 2000, seed },
    )
    expectAllSeen(seen, seed)
  })
})
