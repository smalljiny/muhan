import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { AutoFleeSeam } from '../combat/combatTick.js'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

// 계약 위반 seam 재현 — 프로덕션 `createAutoFlee`는 profile·execute 예외를 스스로 삼키므로, 그 격리가 깨진
// 경우(계약 위반)를 seam 교체로 만든다. 조립 경로(`assembleAndBindCombatTick`)의 나머지는 그대로다.
const seam = vi.hoisted(() => ({
  profile: vi.fn<AutoFleeSeam['profile']>(),
  execute: vi.fn<AutoFleeSeam['execute']>(),
}))
vi.mock('./autoFleeWiring.js', () => ({
  createAutoFlee: (): AutoFleeSeam => ({ profile: seam.profile, execute: seam.execute }),
}))

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { F_SET, PWIMPY } from '../world/hexFlags.js'
import {
  ARENA,
  MONSTER_HIT,
  MISS,
  monster,
  player,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'

/**
 * 자동 도주 seam 예외의 몬스터 단위 격리(#198) — combatTick은 자동 도주 판정 블록(profile → decideFlee →
 * execute)을 try/catch로 감싸지 않는다. 격리는 프로덕션 전투 tick 래퍼(`tickHandlerWiring.ts`
 * `assembleAndBindCombatTick`)가 몬스터 단위로 맡는다. 이 파일은 seam이 계약을 어기고 던져도 그 몬스터의 라운드
 * 뒤처리만 끊기고, 같은 tick의 다음 몬스터 라운드는 계속되며, 실패가 몬스터 id와 함께 1회 기록됨을 고정한다.
 */

const P = 'char-p'
const C0 = `${ARENA}:c0`
const C1 = `${ARENA}:c1`

const harness = useTrackedHarness()

beforeEach(() => {
  seam.profile.mockReset()
  seam.execute.mockReset()
})

describe('자동 도주 seam 예외 격리 — 프로덕션 조립 경로', () => {
  it('첫 몬스터 라운드에서 profile이 던져도 같은 tick의 다음 몬스터가 행동하고, 실패는 첫 몬스터로 1회 기록된다', async () => {
    const h = harness({
      arenaCreatures: [
        monster(C0, '고블린', { enemies: [P], pdice: 1 }),
        monster(C1, '오크', { enemies: [P], pdice: 1 }),
      ],
      seeds: [player(P, '용사', ARENA)],
    })
    await h.enter(P)
    h.clearSent()
    seam.profile.mockImplementationOnce(() => {
      throw new Error('profile 계약 위반')
    })
    seam.profile.mockReturnValue(undefined)

    // 예산 3: c0 근접 명중 + P 반격 빗맞음(→ profile throw) + c1 근접 명중(P는 반격 쿨다운 미도래).
    combatRngScript.load([MONSTER_HIT, MISS, MONSTER_HIT])
    expect(() => h.runCreatureTick()).not.toThrow()
    expect(combatRngScript.remaining()).toBe(0)

    const rounds = h.eventsFor(P).filter((e) => e.type === 'combat:round')
    expect(rounds.map((e) => e.creatureInstanceId)).toEqual([C0, C1])
    expect(seam.profile).toHaveBeenCalledTimes(2)
    expect(seam.execute).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: new Error('profile 계약 위반'),
        creatureInstanceId: C0,
        roomId: ARENA,
      }),
      expect.any(String),
    )
  })

  it('execute가 던져도 같은 tick의 다음 몬스터가 행동한다', async () => {
    const h = harness({
      arenaCreatures: [
        monster(C0, '고블린', { enemies: [P], pdice: 1 }),
        monster(C1, '오크', { enemies: [P], pdice: 1 }),
      ],
      seeds: [player(P, '용사', ARENA)],
    })
    await h.enter(P)
    h.clearSent()
    // PWIMPY·임계 이상 → decideFlee가 굴림 없이 도주로 결정한다.
    seam.profile.mockImplementation((target) => ({
      flags: F_SET(target.flags, PWIMPY),
      hpCurrent: target.hpCurrent,
      hpMax: target.hpCurrent,
      constitution: 10,
      class: 0,
      wimpyValue: target.hpCurrent,
    }))
    seam.execute.mockImplementationOnce(() => {
      throw new Error('execute 계약 위반')
    })

    // 예산 3: c0 근접 명중 + P 반격 빗맞음(→ execute throw) + c1 근접 명중. PWIMPY는 굴림이 없다.
    combatRngScript.load([MONSTER_HIT, MISS, MONSTER_HIT])
    expect(() => h.runCreatureTick()).not.toThrow()
    expect(combatRngScript.remaining()).toBe(0)

    const rounds = h.eventsFor(P).filter((e) => e.type === 'combat:round')
    expect(rounds.map((e) => e.creatureInstanceId)).toEqual([C0, C1])
    expect(seam.execute).toHaveBeenCalledTimes(2)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: new Error('execute 계약 위반'), creatureInstanceId: C0 }),
      expect.any(String),
    )
  })
})
