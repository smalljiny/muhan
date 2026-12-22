import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { PLAYED_SECONDS_MAX, addPlayedSeconds, ageFromPlayedSeconds } from './playTime.js'

/**
 * 누적 접속 시간 순수 함수 불변식(vote-booth-ballot 스펙 §3.11).
 * 비-vacuity 카운터는 docs/specs/property-testing.md 규약을 따른다 — 경로마다 지정 시나리오를 examples로 넣고
 * seed를 메시지에 남긴다. 재현은 `FC_SEED=<n>`.
 */

const RANDOM_RUNS = 300

/** `FC_SEED`가 안전 정수 문자열이면 그 값, 아니면 부호 있는 32비트 무작위 seed. */
function resolveSeed(raw: string | undefined = process.env.FC_SEED): number {
  if (raw !== undefined && /^-?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) {
    return Number(raw)
  }
  return Math.floor(Math.random() * 2 ** 32) - 2 ** 31
}

describe('playTime property', () => {
  it('addPlayedSeconds는 임의 정수 입력에서 [0, MAX] 안의 정수를 낸다', () => {
    const seed = resolveSeed()
    const seen = { floor: 0, inside: 0, cap: 0 }
    const examples: [number, number][] = [
      [86_399, -86_400],
      [172_800, -86_400],
      [PLAYED_SECONDS_MAX - 1, 86_400],
    ]
    fc.assert(
      fc.property(fc.maxSafeInteger(), fc.maxSafeInteger(), (s, d) => {
        const result = addPlayedSeconds(s, d)
        expect(Number.isInteger(result)).toBe(true)
        expect(result).toBeGreaterThanOrEqual(0)
        expect(result).toBeLessThanOrEqual(PLAYED_SECONDS_MAX)
        if (s + d < 0) seen.floor += 1
        else if (s + d > PLAYED_SECONDS_MAX) seen.cap += 1
        else {
          seen.inside += 1
          expect(result).toBe(s + d)
        }
      }),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expect(seen.floor, `floor seed=${seed}`).toBeGreaterThanOrEqual(1)
    expect(seen.inside, `inside seed=${seed}`).toBeGreaterThanOrEqual(1)
    expect(seen.cap, `cap seed=${seed}`).toBeGreaterThanOrEqual(1)
  })

  it('ageFromPlayedSeconds는 누적 초에 단조 비감소다', () => {
    const seed = resolveSeed()
    const seen = { same: 0, older: 0 }
    const examples: [number, number][] = [
      [0, 86_399],
      [86_399, 1],
    ]
    fc.assert(
      fc.property(
        fc.integer({ min: -PLAYED_SECONDS_MAX, max: PLAYED_SECONDS_MAX }),
        fc.nat(),
        (s, step) => {
          const before = ageFromPlayedSeconds(s)
          const after = ageFromPlayedSeconds(s + step)
          expect(after).toBeGreaterThanOrEqual(before)
          if (after === before) seen.same += 1
          else seen.older += 1
        },
      ),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expect(seen.same, `same seed=${seed}`).toBeGreaterThanOrEqual(1)
    expect(seen.older, `older seed=${seed}`).toBeGreaterThanOrEqual(1)
  })

  it('저장 범위 안에서 나이는 18 + floor(초/86400)이다', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: PLAYED_SECONDS_MAX }), (s) => {
        expect(ageFromPlayedSeconds(s)).toBe(18 + Math.floor(s / 86_400))
      }),
      { seed: resolveSeed() },
    )
  })
})
