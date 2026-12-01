import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

// wander-out 재현 — 프로덕션 조립은 creatureTick의 autonomic rng를 기본값 `neverFireRng`로 두고(worldRuntime이
// rng seam을 노출하지 않는다) 프로덕션 코드에 주입 경로를 새로 열지 않는다. 그래서 dice mock과 같은 관례로
// `neverFireRng` export만 `alwaysFireRng`로 바꾼다. 나머지 autonomic 동작은 실제 구현 그대로다.
vi.mock('../world/autonomic.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../world/autonomic.js')>()
  return { ...actual, neverFireRng: actual.alwaysFireRng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  START_TICK,
  monster,
  player,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import { accumulateDamage } from '../combat/enmity.js'

/**
 * 피해를 입은 몬스터가 wander-out으로 사라지면 그 원장이 공유 라우터에서 폐기된다 — 프로덕션 조립 경로(스펙 G2a).
 *
 * 단위 테스트는 각 고리를 따로 고정했다: `world/creatureTick.test.ts`(wander-out splice 직후 훅 호출),
 * `world/creatureRemovedBinding.test.ts`(지연 바인딩 위임), `ws/liveWorldWiring.creatureRemoved.test.ts`(핸들러가
 * 원장을 폐기하고 예외를 삼킨다). 이 파일은 그 사이의 연결 — boot 순서로 만든 슬롯이 worldRuntime의 creatureTick에
 * 전달되고, wiring이 공격 핸들러와 **같은** 원장 라우터로 만든 핸들러를 그 슬롯에 꽂는지 — 를 한 경로로 관통한다.
 */

const P = 'char-p'
/** autonomic wander 게이트(마지막 배회 판정 후 20초 초과) 너머의 시각. 활성화 시각이 `START_TICK`이다. */
const PAST_WANDER_GATE = START_TICK + 21

const harness = useTrackedHarness()

describe('몬스터 tick 프로덕션 조립 — 비사망 소멸 시 원장 폐기(G2a)', () => {
  it('피해를 입은 비공격형 배회 몬스터가 wander-out되면 방에서 빠지고 그 원장이 폐기된다', async () => {
    const m = monster(`${ARENA}:c0`, '들쥐')
    const bystander = monster(`${ARENA}:c1`, '오크', { nextActionAt: PAST_WANDER_GATE + 100 })
    const h = harness({
      arenaCreatures: [m, bystander],
      arenaTraffic: 100,
      seeds: [player(P, '갑돌', ARENA)],
    })
    await h.enter(P)
    const ledgers = h.wiring.attackDeps.ledgers
    accumulateDamage(ledgers.for(m.instanceId), P, 10)
    accumulateDamage(ledgers.for(bystander.instanceId), P, 7)

    h.setNow(PAST_WANDER_GATE)
    h.runCreatureTick()

    // 전투 굴림은 일어나지 않는다(적 없음·비공격형 → 조기 종료).
    expect(combatRngScript.remaining()).toBe(0)
    expect(h.creatureIn(h.arena, m.instanceId)).toBeUndefined()
    expect(ledgers.has(m.instanceId)).toBe(false)
    // 이번 tick에 행동하지 않은 몬스터는 방과 원장이 그대로다.
    expect(h.creatureIn(h.arena, bystander.instanceId)).toBeDefined()
    expect(ledgers.for(bystander.instanceId).get(P)).toBe(7)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
