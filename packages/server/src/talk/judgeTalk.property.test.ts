import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import type { TalkEntry } from 'shared'
import { matchKeyword } from './judgeTalk.js'

/** 키워드 일치 property(monster-keyword-talk §3.11) — 첫 완전 일치 항목만 고른다. */

/** 좁은 집합에서 뽑아 중복 키와 접두 관계가 자주 나오게 한다. */
const nearKeyArb = fc.constantFrom('검', '검술', '누가', '누가?', 'Key', 'key')
const keyArb = fc.oneof(nearKeyArb, fc.string({ minLength: 1, maxLength: 20 }))

const entriesArb: Arbitrary<TalkEntry[]> = fc.array(
  fc.record({ key: keyArb, response: fc.string({ maxLength: 12 }), action: fc.constant(null) }),
  { maxLength: 12 },
)

describe('matchKeyword — property', () => {
  it('참조 구현과 같은 항목을 내고 입력을 바꾸지 않는다', () => {
    fc.assert(
      fc.property(entriesArb, keyArb, (entries, keyword) => {
        const before = structuredClone(entries)
        const reference = entries.find((e) => e.key === keyword)
        expect(matchKeyword(entries, keyword)).toBe(reference)
        expect(entries).toEqual(before)
      }),
    )
  })

  it('항목 키에 없는 문자열이면 undefined다', () => {
    fc.assert(
      fc.property(entriesArb, keyArb, (entries, keyword) => {
        const others = entries.filter((e) => e.key !== keyword)
        expect(matchKeyword(others, keyword)).toBeUndefined()
      }),
    )
  })
})
