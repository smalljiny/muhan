import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { CARETAKER, DM, SUB_DM } from '../combat/constants.js'
import { foldAscii } from '../info/whoList.js'
import { findTellTarget } from './tellTarget.js'

/**
 * 이야기 대상 찾기의 성질 — DM 투명 여부를 이름 다음에 읽어도, 모든 후보의 값을 먼저 읽던 옛 구현과 같은 대상을
 * 고른다. 글자 집합을 작게 두어 완전 일치와 접두 일치가 자주 나온다.
 */

interface Entry {
  readonly name: string
  readonly dmInvisible: boolean
}

/** 옛 구현 — 후보마다 DM 투명 여부를 먼저 보고 이름을 견준다. */
function eagerFindTellTarget(
  entries: readonly Entry[],
  query: string,
  senderClass: number,
): Entry | undefined {
  const wanted = foldAscii(query)
  if (wanted === '') return undefined
  let found: Entry | undefined
  for (const entry of entries) {
    if (entry.dmInvisible && senderClass < DM) continue
    const folded = foldAscii(entry.name)
    if (folded === wanted) return entry
    if (folded.startsWith(wanted)) found = entry
  }
  return found
}

const letter = fc.constantFrom('a', 'A', '가')
const nameArb = fc.string({ unit: letter, minLength: 1, maxLength: 3 })
const queryArb = fc.string({ unit: letter, maxLength: 3 })
const entriesArb = fc.array(fc.record({ name: nameArb, dmInvisible: fc.boolean() }), {
  maxLength: 8,
})
const classArb = fc.constantFrom(1, 4, CARETAKER, SUB_DM, DM, DM + 1)

describe('findTellTarget 성질', () => {
  it('임의의 후보·질의·계급에서 옛 구현과 같은 항목을 고른다', () => {
    fc.assert(
      fc.property(entriesArb, queryArb, classArb, (entries, query, senderClass) => {
        const actual = findTellTarget(entries, query, senderClass, (e) => ({
          name: e.name,
          dmInvisible: () => e.dmInvisible,
        }))
        // 이름이 같은 후보가 여럿일 수 있어 값이 아니라 참조로 견준다.
        expect(actual).toBe(eagerFindTellTarget(entries, query, senderClass))
      }),
      { numRuns: 1000 },
    )
  })
})
