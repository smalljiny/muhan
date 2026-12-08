import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  START_TICK,
  MONSTER_HIT,
  MISS,
  monster,
  player,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import { accumulateDamage, registerEnemy } from '../combat/enmity.js'

/**
 * 전투 tick 치사가 죽인 몬스터에서만 적 항목·원장 항목을 지운다 — 프로덕션 조립 경로(스펙 G2b, D7·D7b).
 *
 * 단위 테스트는 각 고리를 따로 고정했다: `combatTick.killer.test.ts`(라운드 클로저가 행동 몬스터를 `killer`로
 * 넘긴다), `assembleDeathSeams.killerScope.test.ts`(seam이 `killer`에서만 `removeEnemy` + `forget`을 짝으로
 * 부른다). 이 파일은 그 사이의 연결 — wiring이 tick과 사망 seam에 **같은** 원장 라우터를 주고, 슬롯이 실제
 * 핸들러로 위임하며, 4번째 인자가 조립 경로에서 끊기지 않는지 — 를 한 경로로 관통한다.
 *
 * 몬스터 B는 행동 도래 시각을 미래로 둬 이번 tick에 행동하지 않는다. 방 배열에서 A보다 앞에 둬, B가 행동했다면
 * A보다 먼저 P를 쳤을 것이므로 "B는 이번 사망과 무관하다"가 시나리오로 성립한다.
 */

const P = 'char-p'

const harness = useTrackedHarness()

describe('몬스터 전투 tick 프로덕션 조립 — 플레이어 사망 시 죽인 몬스터에서만 제거(G2b)', () => {
  it('A의 근접 치사 → P 부활, A의 enemies·원장에서 P가 빠지고 B의 enemies·원장은 그대로다', async () => {
    const a = monster(`${ARENA}:c1`, '고블린')
    const b = monster(`${ARENA}:c0`, '오크', { nextActionAt: START_TICK + 1 })
    const h = harness({
      arenaCreatures: [b, a],
      seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1 })],
    })
    await h.enter(P)
    const ledgers = h.wiring.attackDeps.ledgers
    registerEnemy(a, P)
    registerEnemy(b, P)
    accumulateDamage(ledgers.for(a.instanceId), P, 10)
    accumulateDamage(ledgers.for(b.instanceId), P, 7)

    // 굴림 예산 2: A 근접 명중 1(P HP<1 → 라운드 끝 사망) + P 반격 빗맞음 1. B는 행동하지 않는다.
    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    // 사망·부활이 실제로 일어났다.
    expect(h.live(P).currentRoom).toBe(REVIVE)
    expect(h.arena.occupants.has(P)).toBe(false)
    // 죽인 몬스터 A: 적 항목과 원장 항목이 짝으로 사라지고, P만 있던 원장은 라우터에서도 지워진다(D8).
    expect(h.creatureIn(h.arena, a.instanceId)?.enemies).not.toContain(P)
    expect(ledgers.has(a.instanceId)).toBe(false)
    // 죽이지 않은 몬스터 B: P를 계속 적으로 기억하고 사망 전 누적 피해도 남는다(오라클 die()).
    expect(h.creatureIn(h.arena, b.instanceId)?.enemies).toEqual([P])
    expect(ledgers.for(b.instanceId).get(P)).toBe(7)
  })
})
