import { describe, it, expect } from 'vitest'
import { serverEventSchema } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { characterStatsEvent } from './characterStatsEvent.js'

/**
 * `character:stats.stats`는 통지 시점 `now`의 유효 능력치다(class-self-buff-skills D4·OQ1) — base `stats`에 활성
 * 자기 강화 기술의 가산을 더한다. 활성 기술이 없을 때의 값은 `characterStatsEvent.test.ts`가 그대로 고정한다.
 */

const NOW = 5000
const UNTIL = NOW + 60

describe('characterStatsEvent — 자기 강화 기술 유효 능력치', () => {
  const character = makeCharacter({
    stats: [16, 12, 13, 10, 14],
    selfBuffs: {
      haste: { until: UNTIL, readyAt: NOW + 600 },
      power: { until: UNTIL, readyAt: NOW + 600 },
    },
  })

  it('활보법(민첩 +15)·기공집결(힘 +3) 활성 → stats가 유효값이다', () => {
    const event = characterStatsEvent(character, NOW)

    expect(event.stats).toEqual([16 + 3, 12 + 15, 13, 10, 14])
    // 와이어 스키마(5-튜플)를 그대로 통과한다.
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('이벤트 배열은 문서 배열과 다른 참조이고, 문서는 base 그대로다', () => {
    const event = characterStatsEvent(character, NOW)

    expect(event.stats).not.toBe(character.stats)
    expect(character.stats).toEqual([16, 12, 13, 10, 14])
  })

  it('통지 시점 now가 until + 1이면(정리 전 만료값) base 값을 싣는다', () => {
    const event = characterStatsEvent(character, UNTIL + 1)

    expect(event.stats).toEqual([16, 12, 13, 10, 14])
  })

  it('until 시각까지는 활성이다(now <= until)', () => {
    expect(characterStatsEvent(character, UNTIL).stats).toEqual([19, 27, 13, 10, 14])
  })
})
