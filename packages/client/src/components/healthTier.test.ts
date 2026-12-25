import { describe, expect, it } from 'vitest'

import { HEALTH_TIER_COLOR, healthTierOf } from './healthTier'

describe('healthTierOf', () => {
  // 경계 비율은 아래 단계에 속한다. 넘어야 위 단계다.
  it.each([
    [80, 'green'],
    [60, 'yellow'],
    [40, 'magenta'],
    [20, 'red'],
  ] as const)('puts exactly %i%% in the lower tier %s', (current, tier) => {
    expect(healthTierOf(current, 100)).toBe(tier)
  })

  it.each([
    [801, 'cyan'],
    [601, 'green'],
    [401, 'yellow'],
    [201, 'magenta'],
  ] as const)('puts %i of 1000, just above the boundary, in the upper tier %s', (current, tier) => {
    expect(healthTierOf(current, 1000)).toBe(tier)
  })

  // 최대치가 어떤 5의 배수여도 정확한 경계는 부동소수점 오차 없이 아래 단계다.
  it('keeps exact boundaries when the maximum is not a round number', () => {
    for (let max = 5; max <= 2000; max += 5) {
      const fifth = max / 5
      expect(healthTierOf(fifth * 4, max)).toBe('green')
      expect(healthTierOf(fifth * 3, max)).toBe('yellow')
      expect(healthTierOf(fifth * 2, max)).toBe('magenta')
      expect(healthTierOf(fifth, max)).toBe('red')
    }
  })

  it('returns cyan at full health and above the maximum', () => {
    expect(healthTierOf(380, 380)).toBe('cyan')
    expect(healthTierOf(500, 380)).toBe('cyan')
  })

  it('returns red for zero or negative health', () => {
    expect(healthTierOf(0, 100)).toBe('red')
    expect(healthTierOf(-5, 100)).toBe('red')
  })

  it('returns red when the maximum is zero or negative', () => {
    expect(healthTierOf(0, 0)).toBe('red')
    expect(healthTierOf(10, 0)).toBe('red')
    expect(healthTierOf(10, -1)).toBe('red')
  })
})

describe('HEALTH_TIER_COLOR', () => {
  it('maps every tier to its health color variable', () => {
    expect(HEALTH_TIER_COLOR).toEqual({
      cyan: 'var(--health-cyan)',
      green: 'var(--health-green)',
      yellow: 'var(--health-yellow)',
      magenta: 'var(--health-magenta)',
      red: 'var(--health-red)',
    })
  })
})
