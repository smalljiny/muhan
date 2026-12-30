import { describe, it, expect } from 'vitest'
import { resolveHpMax, resolveMpMax, serverEventSchema } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { characterStatsEvent } from './characterStatsEvent.js'

/**
 * `character:stats` 변환 헬퍼 스펙.
 *
 * 이 헬퍼는 여러 명령(공격·연마·훈련)이 공유하는 단일 생산자다 — 각자 변환하면 같은 이벤트의
 * 필드 파생 규칙이 갈린다. 그래서 여기서 고정하는 것은 **어느 값이 문서에서 오고 어느 값이
 * 파생인가**다: 최대치(`hpMax`·`mpMax`)를 뺀 필드는 캐릭터 문서 그대로, 최대치는 `resolveHpMax`·`resolveMpMax` 파생이다
 * (저장하지 않는 compute-on-read 계약). 활성 잠력격발은 통지 시점 `now`로 판정해 최대치에 +100을 더한다.
 */
const NOW = 5000

describe('characterStatsEvent', () => {
  it('hpCurrent·mpCurrent·experience·level을 캐릭터 문서에서 그대로 싣는다', () => {
    const character = makeCharacter({
      hpCurrent: 33,
      mpCurrent: 7,
      experience: 4200,
      level: 9,
    })

    expect(characterStatsEvent(character, NOW)).toMatchObject({
      type: 'character:stats',
      hpCurrent: 33,
      mpCurrent: 7,
      experience: 4200,
      level: 9,
    })
  })

  it('stats·gold를 캐릭터 문서에서 그대로 싣는다', () => {
    const character = makeCharacter({ stats: [16, 18, 12, 10, 14], gold: 537 })

    const event = characterStatsEvent(character, NOW)

    expect(event.stats).toEqual([16, 18, 12, 10, 14])
    expect(event.gold).toBe(537)
    // 라이브 문서 배열을 공유하지 않는다(복사 계약)
    expect(event.stats).not.toBe(character.stats)
  })

  it.each([4, 9])('class를 캐릭터 문서에서 그대로 싣는다 (직업 %i)', (characterClass) => {
    expect(characterStatsEvent(makeCharacter({ class: characterClass }), NOW).class).toBe(
      characterClass,
    )
  })

  it('hpMax·mpMax를 resolveHpMax·resolveMpMax로 파생한다 (저장값 아님)', () => {
    const character = makeCharacter({ class: 4, level: 12 })

    const event = characterStatsEvent(character, NOW)

    expect(event.hpMax).toBe(resolveHpMax(character))
    expect(event.mpMax).toBe(resolveMpMax(character))
  })

  it('CARETAKER(초인) 오버라이드가 그대로 반영된다 — 최대치 산술을 재구현하지 않았다', () => {
    const event = characterStatsEvent(makeCharacter({ class: 10, level: 1 }), NOW)

    expect(event.hpMax).toBe(800)
    expect(event.mpMax).toBe(600)
  })

  it('발생한 이벤트가 와이어 계약(serverEventSchema)을 통과한다', () => {
    const parsed = serverEventSchema.safeParse(characterStatsEvent(makeCharacter(), NOW))

    expect(parsed.success).toBe(true)
  })

  describe('잠력격발 유효 최대치 (통지 시점 now)', () => {
    const UNTIL = 1120

    it('활성(now <= until)이면 hpMax·mpMax가 기본 최대치 +100이다', () => {
      const character = makeCharacter({
        class: 4,
        level: 12,
        upDmg: { until: UNTIL, readyAt: 2200 },
      })

      const event = characterStatsEvent(character, UNTIL)

      expect(event.hpMax).toBe(resolveHpMax(character) + 100)
      expect(event.mpMax).toBe(resolveMpMax(character) + 100)
    })

    it('now = until+1(만료)이면 기본 최대치다', () => {
      const character = makeCharacter({
        class: 4,
        level: 12,
        upDmg: { until: UNTIL, readyAt: 2200 },
      })

      const event = characterStatsEvent(character, UNTIL + 1)

      expect(event.hpMax).toBe(resolveHpMax(character))
      expect(event.mpMax).toBe(resolveMpMax(character))
    })

    it('만료 직후 hpCurrent > hpMax도 클램프 없이 그대로 싣고 와이어 계약을 통과한다 (D6)', () => {
      const base = makeCharacter({ class: 4, level: 12, upDmg: { until: UNTIL, readyAt: 2200 } })
      const character = {
        ...base,
        hpCurrent: resolveHpMax(base) + 50,
        mpCurrent: resolveMpMax(base) + 30,
      }

      const event = characterStatsEvent(character, UNTIL + 1)

      expect(event.hpCurrent).toBe(resolveHpMax(base) + 50)
      expect(event.hpCurrent).toBeGreaterThan(event.hpMax)
      expect(event.mpCurrent).toBeGreaterThan(event.mpMax)
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    })
  })
})
