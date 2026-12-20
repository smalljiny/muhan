import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { applyAlignmentDelta } from './alignment.js'

/**
 * applyAlignmentDelta — 처치 성향 적립의 "더한 뒤 상한·하한" 순서(creature.c:305-309)를 고정한다.
 */
describe('applyAlignmentDelta', () => {
  it.each([
    [0, 200, 200],
    [950, 100, 1000],
    [1000, 1, 1000],
    [-950, -100, -1000],
    [-1000, -1, -1000],
    [1000, -200, 800],
    [0, 0, 0],
  ])('(%i, %i) → %i', (current, delta, expected) => {
    expect(applyAlignmentDelta(current, delta)).toBe(expected)
  })

  it('음수 0(-0)을 내지 않는다', () => {
    expect(Object.is(applyAlignmentDelta(0, 0), -0)).toBe(false)
    expect(Object.is(applyAlignmentDelta(-5, 5), -0)).toBe(false)
    expect(Object.is(applyAlignmentDelta(-0, -0), -0)).toBe(false)
  })

  it('델타 열을 fold한 결과가 매 단계 [-1000, 1000]이고 참조 구현과 같다', () => {
    // 참조 구현 — 원본 순서 그대로: 먼저 더하고, 1000 초과면 1000, -1000 미만이면 -1000.
    const reference = (current: number, delta: number): number => {
      let next = current + delta
      if (next > 1000) next = 1000
      if (next < -1000) next = -1000
      return next
    }
    fc.assert(
      fc.property(
        fc.integer({ min: -1000, max: 1000 }),
        fc.array(fc.integer({ min: -200, max: 200 })),
        (start, deltas) => {
          let actual = start
          let expected = start
          for (const delta of deltas) {
            actual = applyAlignmentDelta(actual, delta)
            expected = reference(expected, delta)
            expect(actual).toBeGreaterThanOrEqual(-1000)
            expect(actual).toBeLessThanOrEqual(1000)
            expect(actual).toBe(expected)
          }
        },
      ),
    )
  })
})
