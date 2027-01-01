import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { createRequestRateLimiter } from './requestRateLimiter.js'

/** 시계를 손으로 움직이는 제한기를 만든다. */
function setup(options: {
  capacity: number
  refillPerSec: number
  maxBuckets?: number
  startMs?: number
}) {
  const { startMs = 0, ...limits } = options
  let nowMs = startMs
  const limiter = createRequestRateLimiter({ ...limits, now: () => nowMs })
  const allowed = (key = 'a'): boolean => limiter.check(key).allowed
  return {
    check: limiter.check,
    allowed,
    /** 막힐 때까지 쓴다. 막지 않는 제한기에서도 시험이 끝나게 횟수를 묶는다. */
    drain: () => {
      for (let i = 0; i <= limits.capacity; i += 1) if (!allowed()) return
      throw new Error('한도를 넘었는데 막지 않았다')
    },
    bucketCount: limiter.bucketCount,
    advance: (ms: number) => {
      nowMs += ms
    },
  }
}

const BLOCKED_1S = { allowed: false, retryAfterSec: 1 }

describe('createRequestRateLimiter 한도', () => {
  it('한도만큼 받고 그다음을 막는다. 열쇠끼리는 영향이 없다', () => {
    const t = setup({ capacity: 3, refillPerSec: 1 })

    expect([t.allowed(), t.allowed(), t.allowed()]).toEqual([true, true, true])
    expect(t.check('a')).toEqual(BLOCKED_1S)
    expect(t.check('b')).toEqual({ allowed: true })
  })

  it('지난 시간만큼 찬다', () => {
    const t = setup({ capacity: 3, refillPerSec: 1 })
    for (let i = 0; i < 3; i += 1) t.check('a')

    t.advance(2000)

    expect([t.allowed(), t.allowed(), t.allowed()]).toEqual([true, true, false])
  })

  it.each([2999, 3000, 3_600_000])('%dms를 쉬어도 한도를 넘게 차지 않는다', (ms) => {
    const t = setup({ capacity: 3, refillPerSec: 1 })
    t.check('a')

    t.advance(ms)

    expect([t.allowed(), t.allowed(), t.allowed(), t.allowed()]).toEqual([true, true, true, false])
  })

  it('막힌 요청은 토큰을 쓰지 않는다', () => {
    const t = setup({ capacity: 1, refillPerSec: 1 })
    t.check('a')

    // 0.1을 열 번 더하면 1에 조금 못 미친다.
    for (let i = 0; i < 9; i += 1) {
      t.advance(100)
      expect(t.allowed()).toBe(false)
    }
    t.advance(100)

    expect([t.allowed(), t.allowed()]).toEqual([true, false])
  })
})

describe('createRequestRateLimiter 기다릴 초', () => {
  it.each([
    { refillPerSec: 1, restMs: 0, expected: 1 },
    { refillPerSec: 1, restMs: 500, expected: 1 },
    { refillPerSec: 1, restMs: 999, expected: 1 },
    { refillPerSec: 2, restMs: 0, expected: 1 },
    { refillPerSec: 0.5, restMs: 0, expected: 2 },
    { refillPerSec: 0.5, restMs: 999, expected: 2 },
    { refillPerSec: 0.5, restMs: 1000, expected: 1 },
    { refillPerSec: 0.1, restMs: 7000, expected: 3 },
  ])(
    '1초에 $refillPerSec개에서 다 쓰고 $restMs ms 뒤면 $expected초다',
    ({ refillPerSec, restMs, expected }) => {
      const t = setup({ capacity: 1, refillPerSec })
      t.check('a')
      t.advance(restMs)

      expect(t.check('a')).toEqual({ allowed: false, retryAfterSec: expected })

      t.advance(expected * 1000)
      expect([t.allowed(), t.allowed()]).toEqual([true, false])
    },
  )

  it('1초에 3개로 나누어 차도 Retry-After 뒤에는 받는다', () => {
    // 시계의 시작이 정수가 아니면 뺀 시간도 딱 떨어지지 않는다.
    const t = setup({ capacity: 3, refillPerSec: 3, startMs: 123_456.789 })
    for (let round = 0; round < 200; round += 1) {
      t.drain()
      for (let i = 0; i < 7; i += 1) {
        t.advance(1000 / 21)
        t.check('a')
      }
      t.drain()
      const blocked = t.check('a')
      if (blocked.allowed) throw new Error('막혀야 한다')
      t.advance(blocked.retryAfterSec * 1000)
      expect(t.allowed()).toBe(true)
    }
  })

  it('시계가 정수가 아니어도 Retry-After 뒤에는 받는다', () => {
    for (let i = 0; i < 200; i += 1) {
      const t = setup({ capacity: 1, refillPerSec: 1, startMs: 1000 + i * 0.1 })
      t.check('a')
      expect(t.check('a')).toEqual(BLOCKED_1S)
      t.advance(1000)
      expect(t.allowed()).toBe(true)
    }
  })
})

describe('createRequestRateLimiter 버킷 지우기', () => {
  // 가득 차는 데 2초 걸린다.
  const LIMITS = { capacity: 4, refillPerSec: 2 }

  it('딱 가득 찰 만큼 쉰 버킷은 다음 요청 때 지우고 1ms라도 모자라면 남긴다', () => {
    const t = setup(LIMITS)
    t.check('a')

    t.advance(1999)
    t.check('b')
    expect(t.bucketCount()).toBe(2)

    t.advance(1)
    t.check('b')
    expect(t.bucketCount()).toBe(1)
  })

  it('지워졌다가 다시 와도 한도만큼만 받는다', () => {
    const t = setup(LIMITS)
    t.drain()

    t.advance(2000)

    expect([1, 2, 3, 4, 5].map(() => t.allowed())).toEqual([true, true, true, true, false])
  })

  it('막힌 시각부터 쉰 시간을 잰다', () => {
    const t = setup({ capacity: 1, refillPerSec: 0.5 })
    t.check('a')
    t.advance(1000)
    expect(t.allowed()).toBe(false)

    t.advance(1999)
    t.check('b')
    expect(t.bucketCount()).toBe(2)

    t.advance(1)
    t.check('b')
    expect(t.bucketCount()).toBe(1)
  })

  it('상한을 넘으면 가장 오래 쓰지 않은 것을 지운다', () => {
    const t = setup({ capacity: 1, refillPerSec: 0.001, maxBuckets: 2 })
    t.check('a')
    t.check('b')
    t.check('c')

    expect(t.bucketCount()).toBe(2)
    expect(t.allowed('b')).toBe(false)
    expect(t.allowed('c')).toBe(false)
    expect(t.allowed('a')).toBe(true)
  })

  it('방금 막힌 열쇠는 먼저 지워지지 않는다', () => {
    const t = setup({ capacity: 1, refillPerSec: 0.001, maxBuckets: 2 })
    t.check('a')
    t.check('b')
    expect(t.allowed('a')).toBe(false)

    t.check('c')

    expect(t.bucketCount()).toBe(2)
    expect(t.allowed('a')).toBe(false)
    expect(t.allowed('b')).toBe(true)
  })

  it('상한을 주지 않으면 10,000개까지 둔다', () => {
    const t = setup({ capacity: 1, refillPerSec: 0.001 })
    for (let i = 0; i < 10_001; i += 1) t.check(`key-${i}`)

    expect(t.bucketCount()).toBe(10_000)
    expect(t.allowed('key-1')).toBe(false)
    expect(t.allowed('key-0')).toBe(true)
  })

  it('정수로 센 본보기와 받은 것도 남은 버킷도 같다', () => {
    const step = fc.record({
      key: fc.constantFrom('a', 'b', 'c'),
      waitMs: fc.oneof(fc.constantFrom(0, 333, 334, 1000, 1999, 2000), fc.nat({ max: 3000 })),
    })
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 1, max: 3 }),
        fc.array(step, { maxLength: 80 }),
        (capacity, refillPerSec, steps) => {
          const t = setup({ capacity, refillPerSec })
          // 토큰 하나를 1000으로 세면 밀리초마다 refillPerSec씩 차서 나머지가 없다.
          const full = capacity * 1000
          const model = new Map<string, { level: number; usedAt: number }>()
          let nowMs = 0
          for (const { key, waitMs } of steps) {
            t.advance(waitMs)
            nowMs += waitMs
            const old = model.get(key) ?? { level: full, usedAt: nowMs }
            const level = Math.min(full, old.level + (nowMs - old.usedAt) * refillPerSec)
            const expected = level >= 1000
            model.set(key, { level: expected ? level - 1000 : level, usedAt: nowMs })

            expect(t.allowed(key)).toBe(expected)
            const live = [...model.values()].filter((b) => (nowMs - b.usedAt) * refillPerSec < full)
            expect(t.bucketCount()).toBe(live.length)
          }
        },
      ),
    )
  })
})
