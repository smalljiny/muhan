import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { intInRangeArb } from 'shared/property/arbitraries.testutil'
import { profic } from './weaponProficiency.js'

/** profic 불변식 — 임의 직업·누적값에서 단조 증가하고 0~110 정수다. */

const classArb = intInRangeArb(1, 12)

// 낮은 임계 구간도 고르게 밟도록 크기가 다른 범위를 섞는다.
const valueArb = fc.oneof(
  intInRangeArb(0, 20_000),
  intInRangeArb(0, 7_000_000),
  intInRangeArb(0, 600_000_000),
  fc.maxSafeNat(),
)

describe('profic 불변식', () => {
  it('누적값이 늘면 환산값이 줄지 않는다', () => {
    fc.assert(
      fc.property(classArb, valueArb, valueArb, (cls, a, b) => {
        expect(profic(cls, Math.min(a, b))).toBeLessThanOrEqual(profic(cls, Math.max(a, b)))
      }),
    )
  })

  it('이웃한 두 누적값에서도 줄지 않는다', () => {
    fc.assert(
      fc.property(classArb, intInRangeArb(0, 600_000_000), (cls, value) => {
        expect(profic(cls, value)).toBeLessThanOrEqual(profic(cls, value + 1))
      }),
    )
  })

  it('0~110 사이의 정수다', () => {
    fc.assert(
      fc.property(classArb, valueArb, (cls, value) => {
        const result = profic(cls, value)
        expect(Number.isInteger(result)).toBe(true)
        expect(result).toBeGreaterThanOrEqual(0)
        expect(result).toBeLessThanOrEqual(110)
      }),
    )
  })
})
