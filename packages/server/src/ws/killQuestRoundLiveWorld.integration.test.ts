import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  COUNTER_DAMAGE_ROLL,
  MISS,
  MONSTER_HIT,
  PLAYER_HIT,
  START_TICK,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import {
  A,
  ALREADY,
  B,
  C,
  COMPLETED,
  FIRST,
  QUEST,
  REWARD,
  SECOND,
  enterScene,
  savedExperience,
  sentQuests,
  sentTypes,
} from './killQuestLiveWorld.testutil.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'

/**
 * 자동 전투 라운드의 반격으로 임무 몬스터가 죽었을 때의 알림 통합 테스트(monster-kill-quests 스펙 §3.4).
 *
 * 반격은 표적(적 목록의 첫 사람)을 뺀 적이 먼저 굴리고 표적이 마지막이다. 두 몬스터는 방의 순서대로 한 tick에
 * 라운드를 하나씩 돈다. 명령 경로는 `killQuestLiveWorld.integration.test.ts`가 본다.
 */

/** 반격 명중 — 보상으로 숙련이 올라도 크리티컬이 아닌 굴림을 쓴다. */
const COUNTER_KILL = [PLAYER_HIT, COUNTER_DAMAGE_ROLL, 100]

const harness = useTrackedHarness()

function tick(h: LiveWorldHarness, rolls: readonly number[]): void {
  combatRngScript.load(rolls)
  h.runCreatureTick()
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.logger.error).not.toHaveBeenCalled()
}

/** 두 번째 몬스터를 라운드에서 뺀 장면 — 한 마리의 처치만 본다. */
async function soloMonster(enemies: readonly string[], questnum?: number) {
  const h = await enterScene(harness, { enemies, questnum })
  h.arena.creatures.splice(1, 1)
  return h
}

describe('처치 임무 알림 — 자동 라운드', () => {
  it('죽인 사람이 받으면 스탯 바로 뒤, 방 뷰 앞에 한 번 보낸다', async () => {
    // B가 표적, A가 먼저 반격해 죽인다.
    const rolls = [MISS, ...COUNTER_KILL]
    const plain = await soloMonster([B, A], 0)
    tick(plain, rolls)
    expect(sentQuests(plain)).toEqual([])
    const h = await soloMonster([B, A])

    tick(h, rolls)

    expect(h.creatureIn(h.arena, FIRST.instanceId)).toBeUndefined()
    expect(sentTypes(h, A)).toEqual([
      'combat:round',
      'character:stats',
      'quest:completed',
      'world:room',
    ])
    expect(sentQuests(h)).toEqual([[A, COMPLETED]])
    expect(sentTypes(h, B)).toEqual(['combat:round', 'character:stats', 'world:room'])
    expect(sentTypes(h, C)).toEqual(['world:room'])
    expect(h.lastSaved(A)?.completedQuests).toEqual([QUEST])
    expect(savedExperience(h, A)).toBe(savedExperience(plain, A) + REWARD)
  })

  it('죽이지 않은 사람이 받아도 그 사람에게만 스탯 바로 뒤에 보낸다', async () => {
    // A가 표적이고 B는 먼저 반격해 빗맞는다. A가 죽이지만 적 목록의 마지막은 B다.
    const rolls = [MISS, MISS, ...COUNTER_KILL]
    const plain = await soloMonster([A, B], 0)
    tick(plain, rolls)
    const h = await soloMonster([A, B])

    tick(h, rolls)

    expect(sentQuests(h)).toEqual([[B, COMPLETED]])
    expect(sentTypes(h, B)).toEqual([
      'combat:round',
      'character:stats',
      'quest:completed',
      'world:room',
    ])
    expect(sentTypes(h, A)).toEqual(['combat:round', 'character:stats', 'world:room'])
    expect(h.lastSaved(B)?.completedQuests).toEqual([QUEST])
    expect(savedExperience(h, B)).toBe(savedExperience(plain, B) + REWARD)
    expect(h.lastSaved(A)?.completedQuests ?? []).toEqual([])
  })

  it('한 tick에서 라운드 보고서가 둘이어도 임무 이벤트는 한 번이다', async () => {
    const h = await enterScene(harness, { enemies: [A] })

    // 첫 몬스터: 빗맞음 → A가 처치. 둘째 몬스터: A를 명중(반격 대기 중이라 굴림이 없다).
    tick(h, [MISS, ...COUNTER_KILL, MONSTER_HIT])

    expect(sentTypes(h, A)).toEqual([
      'combat:round',
      'character:stats',
      'quest:completed',
      'world:room',
      'combat:round',
      'character:stats',
    ])
    expect(sentQuests(h)).toEqual([[A, COMPLETED]])
  })

  it('두 번째 처치는 보상 없이 안내만 보낸다', async () => {
    const h = await enterScene(harness, { enemies: [A] })
    tick(h, [MISS, ...COUNTER_KILL, MISS])
    const afterFirst = savedExperience(h, A)
    h.clearSent()

    h.setNow(START_TICK + 10)
    tick(h, [MISS, ...COUNTER_KILL])

    expect(h.creatureIn(h.arena, SECOND.instanceId)).toBeUndefined()
    expect(sentTypes(h, A)).toEqual([
      'combat:round',
      'character:stats',
      'quest:alreadyCompleted',
      'world:room',
    ])
    expect(sentQuests(h)).toEqual([[A, ALREADY]])
    expect(h.lastSaved(A)?.completedQuests).toEqual([QUEST])
    const gained = savedExperience(h, A) - afterFirst
    expect(gained).toBeGreaterThan(0)
    expect(gained).toBeLessThan(REWARD)
  })
})
