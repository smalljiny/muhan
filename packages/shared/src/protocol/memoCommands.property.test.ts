import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { truncateLegacyBytes } from '../naming/legacyByteWidth.js'
import { memoExceedsLimit } from './memoCommands.js'

/**
 * 본문을 80바이트로 잘라 보내도 W4(너무 긴 메모) 판정이 바뀌지 않는다(스펙 D5).
 * 이름 폭이 1 이상이어야 성립하므로 이름은 비어 있지 않은 값만 만든다(와이어 1~64자).
 */

const expectSameVerdict = (recipient: string, text: string) => {
  expect(memoExceedsLimit(recipient, truncateLegacyBytes(text, 80))).toBe(
    memoExceedsLimit(recipient, text),
  )
}

describe('memoExceedsLimit — 80바이트 절단 불변식 property', () => {
  it('임의 이름과 임의 본문에서 절단 전후 판정이 같다', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'binary', minLength: 1, maxLength: 64 }),
        fc.string({ unit: 'binary', maxLength: 200 }),
        expectSameVerdict,
      ),
    )
  })

  it('짧은 이름과 절단 경계 근처의 혼합 본문에서도 같다', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('a', '철', 'ab', '철수'),
        fc.array(fc.constantFrom('a', ' ', '가', '👍'), { minLength: 36, maxLength: 84 }),
        (recipient, chars) => expectSameVerdict(recipient, chars.join('')),
      ),
      { numRuns: 500 },
    )
  })
})
