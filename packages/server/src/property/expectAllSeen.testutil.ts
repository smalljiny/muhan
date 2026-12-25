import { expect } from 'vitest'

/**
 * property 실행 전체에서 센 관측 카운터가 모두 1 이상인지 단언한다(`docs/specs/property-testing.md`
 * "CI 비-vacuity 카운터"). 관측되지 않은 카운터 이름을 모두 모아 seed와 함께 한 번에 알린다.
 */
export function expectAllSeen(stats: Readonly<Record<string, number>>, seed: number): void {
  // `count < 1`이 아니라 부정형으로 걸러 NaN도 관측되지 않은 것으로 본다.
  const missing = Object.entries(stats)
    .filter(([, count]) => !(count >= 1))
    .map(([name]) => name)
  expect(missing, `관측되지 않은 카운터: ${missing.join(', ')} seed=${String(seed)}`).toEqual([])
}
