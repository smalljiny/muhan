import { describe, it, expect } from 'vitest'
import {
  AGE_BASE_YEARS,
  PLAYED_SECONDS_MAX,
  SECONDS_PER_AGE_YEAR,
  VOTING_AGE,
  addPlayedSeconds,
  ageFromPlayedSeconds,
} from './playTime.js'

/** 누적 접속 시간 → 나이, 포화 덧셈(vote-booth-ballot 스펙 §3.2.1). */

describe('누적 접속 시간 상수', () => {
  it('원본 값과 같다(command11.c:197 — 18세 시작·21세 투표, 하루 한 살)', () => {
    expect([AGE_BASE_YEARS, SECONDS_PER_AGE_YEAR, PLAYED_SECONDS_MAX, VOTING_AGE]).toEqual([
      18, 86_400, 2_147_483_647, 21,
    ])
  })
})

describe('ageFromPlayedSeconds — 18 + floor(누적 초/86400)(command11.c:197)', () => {
  it.each<[number | undefined, number]>([
    [undefined, 18],
    [-1, 18],
    [-86_400, 18],
    [0, 18],
    [86_399, 18],
    [86_400, 19],
    [259_199, 20],
    [259_200, 21],
    [PLAYED_SECONDS_MAX, 18 + 24_855],
  ])('%s초 → %i세', (seconds, age) => {
    expect(ageFromPlayedSeconds(seconds)).toBe(age)
  })
})

describe('addPlayedSeconds — [0, PLAYED_SECONDS_MAX] 포화', () => {
  it.each<[string, number | undefined, number, number]>([
    ['하루 미만에서 하루를 빼면 0(magic1.c:543-544)', 86_399, -86_400, 0],
    ['하루 이상이면 그대로 뺀다(magic1.c:545)', 172_800, -86_400, 86_400],
    ['정확히 하루면 0', 86_400, -86_400, 0],
    ['상한에서 포화한다', PLAYED_SECONDS_MAX - 1, 86_400, PLAYED_SECONDS_MAX],
    ['키 부재는 0에서 더한다(magic1.c:552)', undefined, 86_400, 86_400],
    ['키 부재에서 빼도 0', undefined, -86_400, 0],
    ['소수 초는 버려 정수로 둔다', 10, 1.9, 11],
  ])('%s', (_label, current, delta, expected) => {
    expect(addPlayedSeconds(current, delta)).toBe(expected)
  })
})
