import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { TITLE_CUT_BYTES, legacyByteWidth, renderPlayerTitle } from '../index.js'

/**
 * 칭호 그리기 property(title-description-commands 스펙 §3.10). 기대값은 구현과 따로, 왼쪽부터 겹치지 않게
 * 색 표지 쌍과 `}`를 지우는 정규식으로 계산한다 — `{{빨`의 앞 `{`가 남는 원본 판정 순서와 같다.
 */

const unit = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom('a', 'Z', ' ', '~') },
  { weight: 4, arbitrary: fc.constantFrom('가', '한', '😀') },
  { weight: 2, arbitrary: fc.constantFrom(...'빨노파하보녹흰') },
  { weight: 3, arbitrary: fc.constantFrom('{', '}') },
)
const rawTitle = fc.string({ unit, maxLength: 78, size: 'max' })

const expectedFull = (raw: string) => raw.replace(/\{[빨노파하보녹흰]|\}/gu, '')

/** 원본이 세는 바이트 폭 — 남은 `{`(R4)는 세지 않는다. */
const countedWidth = (text: string) => legacyByteWidth(text.replaceAll('{', ''))

/** part의 코드 포인트 열이 whole의 코드 포인트 열의 부분열인지. */
const isSubsequence = (part: string, whole: string) => {
  const rest = [...whole][Symbol.iterator]()
  return [...part].every((char) => {
    for (let next = rest.next(); !next.done; next = rest.next())
      if (next.value === char) return true
    return false
  })
}

describe('renderPlayerTitle property', () => {
  it('비 cut 결과는 색 표지 쌍과 }만 지운 값이다', () => {
    fc.assert(
      fc.property(rawTitle, (raw) => {
        const full = renderPlayerTitle(raw, false)
        expect(full).toBe(expectedFull(raw))
        expect(full).not.toContain('}')
      }),
      { numRuns: 500 },
    )
  })

  it('cut 결과는 비 cut 결과의 접두이고, 센 폭이 35바이트를 넘지 않는 가장 긴 값이다', () => {
    fc.assert(
      fc.property(rawTitle, (raw) => {
        const full = renderPlayerTitle(raw, false)
        const cut = renderPlayerTitle(raw, true)
        expect(full.startsWith(cut)).toBe(true)
        expect(countedWidth(cut)).toBeLessThanOrEqual(TITLE_CUT_BYTES)
        expect(isSubsequence(cut, raw)).toBe(true)
        const [next] = full.slice(cut.length)
        if (next !== undefined) {
          expect(countedWidth(cut + next)).toBeGreaterThan(TITLE_CUT_BYTES)
        }
      }),
      { numRuns: 500 },
    )
  })
})
