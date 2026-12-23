import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { josaFor, withJosa, type JosaPair } from '../index.js'

/** 쌍마다 나올 수 있는 두 조사. 구현의 표를 쓰지 않고 따로 적는다. */
const CHOICES: readonly (readonly [JosaPair, readonly [string, string]])[] = [
  ['은/는', ['은', '는']],
  ['이/가', ['이', '가']],
  ['을/를', ['을', '를']],
  ['과/와', ['과', '와']],
  ['으로/로', ['으로', '로']],
  ['이라면/라면', ['이라면', '라면']],
]

const unit = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom('(', ')') },
  { weight: 3, arbitrary: fc.constantFrom('가', '검', '칼', 'a', '2', 'ㄱ') },
  { weight: 2, arbitrary: fc.constantFrom(' ', '-', '~', '*', '😀', '\ud83d') },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }) },
)
const anyWord = fc.string({ unit, maxLength: 40, size: 'max' })

describe('josa property', () => {
  it('한글 음절 전체에서 받침 판정이 NFD 길이와 같다', () => {
    const syllables = Array.from({ length: 0xd7a3 - 0xac00 + 1 }, (_, offset) =>
      String.fromCodePoint(0xac00 + offset),
    )
    const mismatches = syllables.filter((syllable) => {
      const jamo = [...syllable.normalize('NFD')]
      const subject = jamo.length === 3 ? '이' : '가'
      const direction = jamo.length === 3 && jamo[2] !== '\u11af' ? '으로' : '로'
      return josaFor(syllable, '이/가') !== subject || josaFor(syllable, '으로/로') !== direction
    })
    expect(syllables).toHaveLength(11172)
    expect(mismatches).toEqual([])
  })

  it('임의 문자열에서 앞말을 그대로 두고 쌍의 둘 중 하나를 붙인다', () => {
    fc.assert(
      fc.property(anyWord, fc.constantFrom(...CHOICES), (word, [pair, choices]) => {
        const result = withJosa(word, pair)
        expect(result.startsWith(word)).toBe(true)
        expect(choices).toContain(result.slice(word.length))
        expect(result.slice(word.length)).toBe(josaFor(word, pair))
      }),
    )
  })

  // 20만 자는 짝을 매번 다시 찾는 O(n²) 구현이면 시간 안에 끝나지 않는다.
  it.each([10_000, 200_000])('괄호·기호가 %i자 이어져도 바로 끝난다', (length) => {
    const half = length / 2
    const cases: readonly (readonly [string, string])[] = [
      [`검${'()'.repeat(half)}`, '이'],
      [`검${'('.repeat(half)}${')'.repeat(half)}`, '이'],
      [`검${')'.repeat(length)}`, '이'],
      [`검${'('.repeat(length)}`, '이'],
      [`검${'*'.repeat(length)}`, '이'],
      ['()'.repeat(half), '가'],
      [`${'('.repeat(half)}검${')'.repeat(half)}`, '이'],
    ]
    const startedAt = performance.now()
    const results = cases.map(([word]) => josaFor(word, '이/가'))
    const elapsedMs = performance.now() - startedAt
    expect(results).toEqual(cases.map(([, expected]) => expected))
    expect(elapsedMs).toBeLessThan(3000)
  })
})
