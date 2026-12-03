import { afterEach, describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  MISS,
  COUNTER_HIT,
  monster,
  player,
  only,
  buildHarness,
  expectAllSentWireValid,
} from './creatureTickLiveWorld.testutil.js'

/**
 * 금화 드롭 통합 테스트(#196 Story 5) — 프로덕션 조립 경로(바인딩 슬롯 + worldRuntime + wiring)에서 tick
 * 반격 처치가 사망 seam의 드롭 투입을 거쳐 라운드 뒤 통지기의 `world:room`에 금화로 실리는지 검증한다.
 *
 * 굴림은 메인 통합 테스트의 "방 뷰 갱신" 관례와 같다: 몬스터 근접 빗맞음 1 + P 반격 명중 3(처치).
 */

const P = 'char-p'
const Q = 'char-q'
const GOLD = 500

afterEach(() => {
  combatRngScript.reset()
})

describe('몬스터 전투 tick 프로덕션 조립 — 금화 드롭', () => {
  it('반격 처치 뒤 방 점유자 두 명이 받은 world:room에 금화가 있고 송신 이벤트가 와이어 스키마를 통과한다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', { hpmax: 10, hpcur: 1, enemies: [P], gold: GOLD })
    const h = buildHarness({
      arenaCreatures: [m],
      seeds: [player(P, '갑돌', ARENA), player(Q, '을순', ARENA)],
    })
    await h.enter(P)
    await h.enter(Q)
    h.clearSent()

    // 굴림 예산 4: 몬스터 근접 P 빗맞음 1 + P 반격 명중 3(처치).
    combatRngScript.load([MISS, ...COUNTER_HIT])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    expect(h.creatureIn(h.arena, m.instanceId)).toBeUndefined()

    for (const occupant of [P, Q]) {
      const view = only(h.eventsFor(occupant), 'world:room')
      expect(view.roomId).toBe(ARENA)
      expect(view.items).toContainEqual({ instanceId: `${m.instanceId}:gold`, name: `${GOLD}냥` })
    }
    expectAllSentWireValid(h)
  })
})
