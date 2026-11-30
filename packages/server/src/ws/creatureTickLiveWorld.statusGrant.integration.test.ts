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
  MONSTER_HIT,
  MISS,
  monster,
  player,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { F_ISSET, MBLNDR, MPOISS, PBLIND, PPOISN } from '../world/hexFlags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'

/**
 * 특수공격 상태 부여 통합 테스트(스펙 G2·완료 기준 5) — 프로덕션 조립 경로(liveWorldWiring → combatTick →
 * 라운드 통지기 0단계)에서 몬스터 근접 명중의 특수공격 마커가 라이브 문서·전투상태 flags·저장 스냅샷에 남는다.
 *
 * 특수공격 게이트 굴림은 `resolveSpecialAttack` 순서(MBRETH→MENEDR→MPOISS→MDISEA→MBLNDR→MDISIT)를 따르며
 * 세팅된 플래그의 게이트만 굴린다. 몬스터 하나에 플래그 하나만 둬 게이트 굴림이 1개다.
 */

const P = 'char-p'
/** 특수공격 게이트 `rng(1,100)` 최솟값 — MPOISS(≤15)·MBLNDR(≤10) 게이트 모두 통과. */
const GATE_PASS = 1

const harness = useTrackedHarness()

describe('몬스터 특수공격 상태 부여 — 프로덕션 조립 경로', () => {
  it('MBLNDR 근접 명중 → 라운드 직후 전투상태 flags에 PBLIND, 라이브·저장 문서에 무기한 blind', async () => {
    const m = monster(`${ARENA}:c0`, '눈멀게', { enemies: [P], flags: flagsHex(MBLNDR) })
    const h = harness({ arenaCreatures: [m], seeds: [player(P, '갑돌', ARENA)] })
    await h.enter(P)
    expect(F_ISSET(h.state(P).flags, PBLIND)).toBe(false)

    // 굴림 예산 3: 몬스터 근접 명중 1 + MBLNDR 게이트 1 + P 반격 빗맞음 1.
    combatRngScript.load([MONSTER_HIT, GATE_PASS, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(F_ISSET(h.state(P).flags, PBLIND)).toBe(true)
    expect(h.live(P).statusEffects?.blind?.until).toBe(INDEFINITE_UNTIL)
    // 되쓰기(1단계)가 부여(0단계) 문서 위에 hp·mp를 얹어 저장 스냅샷에도 blind가 남는다.
    expect(h.lastSaved(P)?.statusEffects?.blind?.until).toBe(INDEFINITE_UNTIL)
  })

  it('MPOISS 근접 명중 → 무기한 poison 부여와 전투상태 flags PPOISN', async () => {
    const m = monster(`${ARENA}:c0`, '독거미', { enemies: [P], flags: flagsHex(MPOISS) })
    const h = harness({ arenaCreatures: [m], seeds: [player(P, '갑돌', ARENA)] })
    await h.enter(P)

    // 굴림 예산 3: 몬스터 근접 명중 1 + MPOISS 게이트 1 + P 반격 빗맞음 1.
    combatRngScript.load([MONSTER_HIT, GATE_PASS, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(h.live(P).statusEffects?.poison).toEqual({ until: INDEFINITE_UNTIL, interval: 0 })
    expect(F_ISSET(h.state(P).flags, PPOISN)).toBe(true)
  })
})
