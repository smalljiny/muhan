import type { TickAwardCollector } from './tickAwardCollector.js'

/** `withOpenerAwards` 의존성 — 오프너 범위 수집기(tick 인스턴스와 공유하면 안 된다, attack.ts deps JSDoc). */
export interface OpenerAwardsDeps {
  readonly openerAwards: Pick<TickAwardCollector, 'begin' | 'end' | 'current'>
}

/** 작업 반환값과 그 작업 중 사망 seam이 기록한 경험치 수령자 id 사본. */
export interface OpenerAwardsResult<T> {
  readonly value: T
  readonly awardedIds: readonly string[]
}

/**
 * 오프너 범위 수집기를 `work` 한 번에만 켠다 — `begin()` → `work()` → 수령자 id를 `end()`가 비우기 **전에**
 * 복사 → `finally` `end()`. `finally`라 작업이 던져도 수집기가 켜진 채 남지 않고, 예외는 그대로 전파한다.
 * 근접 공격(`handlers/attack.ts`)과 주문 시전(`handlers/cast.ts`)이 함께 쓴다.
 */
export function withOpenerAwards<T>(deps: OpenerAwardsDeps, work: () => T): OpenerAwardsResult<T> {
  deps.openerAwards.begin()
  try {
    const value = work()
    return { value, awardedIds: [...deps.openerAwards.current()] }
  } finally {
    deps.openerAwards.end()
  }
}
