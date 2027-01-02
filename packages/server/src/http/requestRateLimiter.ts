const DEFAULT_MAX_BUCKETS = 10_000
/** 토큰 하나로 치는 값. 나누어 채운 토큰은 부동소수점 오차로 1에 조금 못 미칠 수 있다. */
const ONE_TOKEN = 1 - 1e-9

interface RequestRateLimiterOptions {
  /** 한꺼번에 받는 요청 수. */
  readonly capacity: number
  /** 1초에 채워지는 수. */
  readonly refillPerSec: number
  /** 뒤로 가지 않는 시계(ms). */
  readonly now: () => number
  /** 버킷 수의 상한. */
  readonly maxBuckets?: number
}

interface Bucket {
  readonly tokens: number
  readonly usedAtMs: number
}

type CheckResult = { allowed: true } | { allowed: false; retryAfterSec: number }

interface RequestRateLimiter {
  /** 요청 하나를 센다. 막힌 요청은 토큰을 쓰지 않는다. */
  check(key: string): CheckResult
  /** 시험용: 남아 있는 버킷 수. */
  bucketCount(): number
}

/** 열쇠마다 토큰 버킷을 하나씩 두는 제한기를 만든다. */
export function createRequestRateLimiter({
  capacity,
  refillPerSec,
  now,
  maxBuckets = DEFAULT_MAX_BUCKETS,
}: RequestRateLimiterOptions): RequestRateLimiter {
  // 막힐 때도 지우고 다시 넣으므로 앞쪽이 가장 오래 쓰지 않은 버킷이다.
  const buckets = new Map<string, Bucket>()
  const fullAfterMs = (capacity / refillPerSec) * 1000

  // 토큰이 얼마였든 이만큼 쉬면 가득 차 새것과 같다. 쓴 차례대로 있으므로 아닌 것을 만나면 멈춘다.
  function dropFullBuckets(nowMs: number): void {
    for (const [key, bucket] of buckets) {
      if (nowMs - bucket.usedAtMs < fullAfterMs) return
      buckets.delete(key)
    }
  }

  function dropOverflow(): void {
    for (const key of buckets.keys()) {
      if (buckets.size <= maxBuckets) return
      buckets.delete(key)
    }
  }

  function refilledTokens(key: string, nowMs: number): number {
    const bucket = buckets.get(key)
    if (bucket === undefined) return capacity
    return Math.min(capacity, bucket.tokens + ((nowMs - bucket.usedAtMs) / 1000) * refillPerSec)
  }

  return {
    check(key) {
      const nowMs = now()
      dropFullBuckets(nowMs)
      const tokens = refilledTokens(key, nowMs)
      const allowed = tokens >= ONE_TOKEN
      buckets.delete(key)
      buckets.set(key, { tokens: allowed ? Math.max(0, tokens - 1) : tokens, usedAtMs: nowMs })
      dropOverflow()
      if (allowed) return { allowed }
      return { allowed, retryAfterSec: Math.ceil((ONE_TOKEN - tokens) / refillPerSec) }
    },
    bucketCount: () => buckets.size,
  }
}
