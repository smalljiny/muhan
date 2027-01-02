import type { ServerEvent } from 'shared'
import type { StatsState } from '../transport/wsClient.js'

/**
 * 클라이언트 `character:stats` 테스트 픽스처 — 스탯 스냅샷과 그 와이어 이벤트 형태를 한 곳에서 만든다.
 *
 * `roomFixtures.testutil.ts`와 같은 방향이다: 컴포넌트(`StatsPanel`)는 `type` 없는 `StatsState`를
 * props로 받고, 전송 계층 테스트는 소켓으로 흘려보낼 이벤트가 필요하다. `statsEvent`가 후자를 전자에서
 * 파생시켜 기대값과 입력이 갈라지지 않게 한다.
 */

/** 모든 필드를 채운 기본 스탯. `overrides`로 필요한 필드만 갈아 끼운다. */
export function makeStats(overrides: Partial<StatsState> = {}): StatsState {
  return {
    hpCurrent: 20,
    hpMax: 30,
    mpCurrent: 5,
    mpMax: 10,
    experience: 100,
    level: 2,
    stats: [10, 11, 12, 13, 14],
    gold: 50,
    class: 4,
    name: '나래',
    title: null,
    ...overrides,
  }
}

/** 무적의 스탯. 방의 `trainingClass`가 있으면 `수련`과 `잠력격발`이 모두 보인다. */
export function invincibleStats(): StatsState {
  return makeStats({ class: 9 })
}

/** 스탯 스냅샷을 와이어 `character:stats` 이벤트로 감싼다. */
export function statsEvent(stats: StatsState): Extract<ServerEvent, { type: 'character:stats' }> {
  return { type: 'character:stats', ...stats }
}
