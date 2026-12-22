import { describe, it, expect } from 'vitest'
import { MARRIAGE_AGE, SECONDS_PER_AGE_YEAR, ageFromPlayedSeconds } from './playTime.js'

/** 결혼 최소 나이 경계(command11.c:1134·1169) — 누적 접속 7일에 25세가 된다. */
describe('MARRIAGE_AGE', () => {
  const SEVEN_DAYS = 7 * SECONDS_PER_AGE_YEAR

  it('누적 7일에서 1초 모자라면 결혼 나이에 못 미친다', () => {
    expect(ageFromPlayedSeconds(SEVEN_DAYS - 1)).toBeLessThan(MARRIAGE_AGE)
  })

  it('누적 7일이면 정확히 결혼 나이다', () => {
    expect(ageFromPlayedSeconds(SEVEN_DAYS)).toBe(MARRIAGE_AGE)
  })
})
