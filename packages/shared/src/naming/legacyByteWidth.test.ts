import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { legacyByteWidth, truncateLegacyBytes } from './legacyByteWidth.js'

/**
 * 원본 EUC-KR 바이트 폭(command-aliases D7). 코드 포인트마다 ASCII(< 0x80)는 1, 그 밖은 2로 센다.
 * 절단은 반쪽 글자를 남기지 않는다. 상한 판정과 화면 칸 맞춤이 함께 쓴다.
 */

describe('legacyByteWidth', () => {
  it.each([
    ['', 0],
    ['abc', 3],
    ['공격', 4],
    ['a공', 3],
    // 서로게이트 쌍도 코드 포인트 하나라 2로 센다
    ['😀', 2],
  ])('%j의 폭은 %i다', (text, width) => {
    expect(legacyByteWidth(text)).toBe(width)
  })
})

describe('truncateLegacyBytes', () => {
  it('폭을 넘기는 글자를 반쪽으로 자르지 않고 통째로 버린다', () => {
    expect(truncateLegacyBytes('가나다', 5)).toBe('가나')
  })

  it('ASCII 뒤 한글이 상한을 넘으면 그 한글을 버린다', () => {
    expect(truncateLegacyBytes('abc가', 4)).toBe('abc')
  })

  it.each([
    // 원본 `%-4.4s` 직업 자르기(info-who-list 계획 P6)
    ['권법가', '권법'],
    ['운영자', '운영'],
    ['a권법', 'a권'],
    ['', ''],
  ])('%j를 4바이트로 자르면 %j다', (text, cut) => {
    expect(truncateLegacyBytes(text, 4)).toBe(cut)
  })

  it('상한 안이면 그대로 돌려준다', () => {
    expect(truncateLegacyBytes('abc', 255)).toBe('abc')
  })

  it('임의 문자열·상한에서 결과는 접두이고 폭이 상한 이하이며 다음 글자를 붙이면 상한을 넘는다', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'binary', maxLength: 200 }),
        fc.integer({ min: 0, max: 300 }),
        (s, n) => {
          const result = truncateLegacyBytes(s, n)
          expect(s.startsWith(result)).toBe(true)
          expect(legacyByteWidth(result)).toBeLessThanOrEqual(n)
          if (result.length < s.length) {
            const next = String.fromCodePoint(s.slice(result.length).codePointAt(0) as number)
            expect(legacyByteWidth(result + next)).toBeGreaterThan(n)
          }
        },
      ),
    )
  })
})
