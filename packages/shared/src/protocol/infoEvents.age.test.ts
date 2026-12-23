import { describe, expect, it } from 'vitest'
import { infoResultEventSchema } from './infoEvents.js'

/** 사용자검색 결과의 나이(play-time-display 스펙 §3.1) — 필수 정수 AGE_BASE_YEARS 이상. */

const WHOIS_WITHOUT_AGE = {
  type: 'info:result',
  action: 'whois',
  name: 'Alice',
  gender: 'female',
  level: 7,
  class: 4,
  race: 1,
}

const accepts = (event: unknown): boolean => infoResultEventSchema.safeParse(event).success

describe('infoResultEventSchema whois age', () => {
  it.each([18, 19, 24_873])('%d를 받는다', (age) => {
    expect(accepts({ ...WHOIS_WITHOUT_AGE, age })).toBe(true)
  })

  it('누락을 거부한다', () => {
    expect(accepts(WHOIS_WITHOUT_AGE)).toBe(false)
  })

  it.each([17, 18.5])('%d를 거부한다', (age) => {
    expect(accepts({ ...WHOIS_WITHOUT_AGE, age })).toBe(false)
  })

  it('남의 접속 시간(playedSeconds)이 들면 거부한다', () => {
    expect(accepts({ ...WHOIS_WITHOUT_AGE, age: 18, playedSeconds: 0 })).toBe(false)
  })
})
