import { describe, it, expect } from 'vitest'
import { consumeDaily, fullHealDailyMax, seoulDayKey, type DailyCounter } from './dailyLimit.js'

/** UTC 구성 요소로 epoch 초를 만든다. */
function utcSec(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number {
  return Date.UTC(y, mo - 1, d, h, mi, s) / 1000
}

describe('fullHealDailyMax', () => {
  it('level 1은 C 절삭(trunc((1-5)/3) = -1)으로 9가 되지만 하한 10을 돌려준다', () => {
    expect(fullHealDailyMax(1)).toBe(10)
  })

  it('level 17은 10을 돌려준다', () => {
    expect(fullHealDailyMax(17)).toBe(10)
  })

  it('level 28은 10을 돌려준다(11로 오르기 직전 경계)', () => {
    expect(fullHealDailyMax(28)).toBe(10)
  })

  it('level 29는 11을 돌려준다(첫 증가 경계)', () => {
    expect(fullHealDailyMax(29)).toBe(11)
  })

  it('level 40은 11을 돌려준다', () => {
    expect(fullHealDailyMax(40)).toBe(11)
  })

  it('level 100은 16을 돌려준다', () => {
    expect(fullHealDailyMax(100)).toBe(16)
  })
})

describe('seoulDayKey', () => {
  it('KST 자정 1초 전(14:59:59Z)은 같은 날 키를 돌려준다', () => {
    expect(seoulDayKey(utcSec(2026, 12, 6, 14, 59, 59))).toBe('2026-12-06')
  })

  it('KST 자정(15:00:00Z)에 다음 날 키로 넘어간다', () => {
    expect(seoulDayKey(utcSec(2026, 12, 6, 15, 0, 0))).toBe('2026-12-07')
  })

  it('UTC 날짜가 달라도 KST 날짜가 같으면 같은 키다', () => {
    const late = seoulDayKey(utcSec(2026, 12, 5, 15, 30))
    const early = seoulDayKey(utcSec(2026, 12, 6, 0, 30))
    expect(late).toBe(early)
    expect(late).toBe('2026-12-06')
  })

  it('epoch 0은 1970-01-01이다', () => {
    expect(seoulDayKey(0)).toBe('1970-01-01')
  })
})

describe('consumeDaily', () => {
  const max = 10
  const sameDayReset = utcSec(2026, 12, 6, 1, 0)
  const sameDayNow = utcSec(2026, 12, 6, 10, 0)

  it('(a) 같은 날 cur 3이면 허용하고 1 차감하며 lastReset은 그대로다', () => {
    const counter: DailyCounter = { cur: 3, lastReset: sameDayReset }
    const result = consumeDaily(counter, max, sameDayNow)
    expect(result.allowed).toBe(true)
    expect(result.next.cur).toBe(2)
    expect(result.next.lastReset).toBe(sameDayReset)
  })

  it('(b) 같은 날 cur 0이면 거부하고 next는 입력과 같은 값이다', () => {
    const counter: DailyCounter = { cur: 0, lastReset: sameDayReset }
    const result = consumeDaily(counter, max, sameDayNow)
    expect(result.allowed).toBe(false)
    expect(result.next).toEqual({ cur: 0, lastReset: sameDayReset })
  })

  it('(c) 날짜가 다르면 max로 리셋한 뒤 1 차감하고 lastReset을 now로 바꾼다', () => {
    const counter: DailyCounter = { cur: 0, lastReset: utcSec(2026, 12, 5, 1, 0) }
    const result = consumeDaily(counter, max, sameDayNow)
    expect(result.allowed).toBe(true)
    expect(result.next.cur).toBe(max - 1)
    expect(result.next.lastReset).toBe(sameDayNow)
  })

  it('(d) 연도만 다르고 월·일이 같아도 리셋한다(D7)', () => {
    const counter: DailyCounter = { cur: 0, lastReset: utcSec(2025, 12, 6, 1, 0) }
    const result = consumeDaily(counter, max, sameDayNow)
    expect(result.allowed).toBe(true)
    expect(result.next).toEqual({ cur: max - 1, lastReset: sameDayNow })
  })

  it('(e) lastReset 0 시드는 첫 판정에서 리셋된다', () => {
    const counter: DailyCounter = { cur: 3, lastReset: 0 }
    const result = consumeDaily(counter, max, sameDayNow)
    expect(result.allowed).toBe(true)
    expect(result.next).toEqual({ cur: max - 1, lastReset: sameDayNow })
  })

  it('(f) frozen 입력을 넘겨도 던지지 않고 입력 값이 그대로다', () => {
    const sameDay = Object.freeze({ cur: 3, lastReset: sameDayReset })
    const stale = Object.freeze({ cur: 0, lastReset: 0 })
    expect(() => consumeDaily(sameDay, max, sameDayNow)).not.toThrow()
    expect(() => consumeDaily(stale, max, sameDayNow)).not.toThrow()
    expect(sameDay).toEqual({ cur: 3, lastReset: sameDayReset })
    expect(stale).toEqual({ cur: 0, lastReset: 0 })
  })
})
