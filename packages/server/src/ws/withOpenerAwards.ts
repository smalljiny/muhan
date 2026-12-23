import type { KillQuestResult } from '../quest/killQuest.js'
import type { TickAwardCollector } from './tickAwardCollector.js'

/** `withOpenerAwards` 의존성 — 오프너 범위 수집기(tick 인스턴스와 공유하면 안 된다, attack.ts deps JSDoc). */
export interface OpenerAwardsDeps {
  readonly openerAwards: Pick<TickAwardCollector, 'begin' | 'end' | 'current'>
}

/** 작업 중 사망 seam이 기록한 경험치 수령자 id 사본과 처치 임무 결과(처치 순서). */
export interface OpenerAwards {
  readonly awardedIds: readonly string[]
  readonly quests: readonly KillQuestResult[]
}

/** 작업 반환값과 그 작업 중의 수집분. */
export interface OpenerAwardsResult<T> extends OpenerAwards {
  readonly value: T
}

/**
 * 오프너 범위 수집기를 `work` 한 번에만 켠다 — `begin()` → `work()` → 수령자 id를 `end()`가 비우기 **전에**
 * 복사 → `finally` `end()`(임무 결과를 돌려준다). `finally`라 작업이 던져도 수집기가 켜진 채 남지 않고, 예외는 그대로 전파한다.
 * 근접 공격(`handlers/attack.ts`)·직업 기술(`handlers/skillStrike.ts`)·공격 주문(`handlers/executeOffensiveSpell.ts`)이
 * 함께 쓴다.
 */
export function withOpenerAwards<T>(deps: OpenerAwardsDeps, work: () => T): OpenerAwardsResult<T> {
  deps.openerAwards.begin()
  let quests: readonly KillQuestResult[]
  let done: Pick<OpenerAwardsResult<T>, 'value' | 'awardedIds'>
  try {
    const value = work()
    done = { value, awardedIds: [...deps.openerAwards.current()] }
  } finally {
    quests = deps.openerAwards.end()
  }
  return { ...done, quests }
}
