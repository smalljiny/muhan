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
  COUNTER_DAMAGE_ROLL,
  COUNTER_HIT,
  MISS,
  NO_CRIT,
  PLAYER_HIT,
  START_TICK,
  expectedCounterDamage,
  monster,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { PALADIN } from '../combat/constants.js'
import { SEED_DEXTERITY } from '../world/characterFixtures.testutil.js'
import { F_SET, MEAGGR } from '../world/hexFlags.js'

/**
 * 처치 성향 적립이 등록 전투상태에 바로 반영되는지 — 프로덕션 조립 경로 통합 테스트(성향 스칼라 범위 토픽 D6).
 *
 * 몬스터 처치 seam(`ws/assembleDeathSeams.ts`)은 기여자 문서에 `-trunc(몬스터 성향/5)`를 적립한 뒤
 * 등록 전투상태의 `alignment`를 **같은 객체에 in-place로** 맞춘다(`syncCombatAlignment`). 원본은 매 판정에
 * `ply->alignment`를 읽으므로, 공격 명령 재조립(`registerAttack`·`refreshCombatState`) 없이도 다음 자동
 * 라운드의 PALADIN 보정(command5.c:266-278)과 다음 tick의 성향형 선공(MEAGGR)이 새 값을 봐야 한다.
 *
 * 처치도 크리처 tick의 자동 반격으로 일으킨다 — 세션 진입 때 조립한 전투상태 하나가 처치 전·처치·다음
 * 라운드 내내 쓰이고, 어떤 경로도 그 사이에 전투상태를 다시 조립하지 않는다(오프너 공격 핸들러는 공격
 * 직전에 전투상태를 새로 등록하므로 "같은 객체" 단언에 쓰지 않는다).
 *
 * 몬스터 행동 시각은 `nextActionAt`(민첩 < 20이면 3초 주기)으로 엇갈려, 한 tick에 한 몬스터만 행동하게 한다.
 *
 * 굴림 예산(처치 tick): 피해자 근접 빗맞음 1 → 플레이어 반격 명중·피해·크리 3(`COUNTER_HIT`). 처치 전 성향
 * (200 또는 0)은 PALADIN 보정 분기가 거짓이거나 PALADIN이 아니라 보정 굴림이 없다.
 * 굴림 예산(다음 자동 라운드): 구경꾼 근접 빗맞음 1 → 플레이어 반격 명중·피해 2 → (성향 > 250이면) PALADIN
 * `rng(1,3)` 1 → 크리 1.
 * 굴림 예산(MEAGGR 선공 tick): 자격 후보가 없으면 0개, 있으면 표적 선택 pick 1개(몬스터 민첩이 플레이어
 * 이상이라 민첩 회피 굴림은 단축평가로 굴리지 않는다).
 */

const P = 'char-p'
const VICTIM = `${ARENA}:c0`
const BYSTANDER = `${ARENA}:c1`
const AGGRESSOR = `${ARENA}:c2`

/** PALADIN 선행 보너스 굴림 `rng(1,3)` 값. */
const PALADIN_ROLL = 2
/** 선공 표적 선택 pick — 단일 후보의 가중치 안. */
const PICK_FIRST = 1

const harness = useTrackedHarness()

/** 현재 시각의 크리처 tick에서 피해자(HP 1)가 빗맞히고 플레이어 반격 한 대로 처치된다. 굴림 예산 4. */
function killVictimInTick(h: LiveWorldHarness): void {
  combatRngScript.load([MISS, ...COUNTER_HIT])
  h.runCreatureTick()
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.creatureIn(h.arena, VICTIM)).toBeUndefined()
}

describe('처치 성향 적립 — 다음 자동 라운드 PALADIN 보정(D6)', () => {
  /**
   * PALADIN(성향 200)이 START_TICK에 피해자를 처치하고, 다음 tick에 구경꾼(오크)에게 반격한 피해를 돌려준다.
   * `bonusRolls`는 반격 피해와 크리 사이에 넣을 PALADIN 보정 굴림이다.
   */
  async function paladinScenario(victimAlignment: number, bonusRolls: readonly number[]) {
    const h = harness({
      arenaCreatures: [
        monster(VICTIM, '고블린', { hpcur: 1, alignment: victimAlignment, enemies: [P] }),
        // 처치 tick에는 행동하지 않는다.
        monster(BYSTANDER, '오크', { enemies: [P], nextActionAt: START_TICK + 1 }),
      ],
      seeds: [player(P, '성기사', ARENA, { class: PALADIN, alignment: 200 })],
    })
    await h.enter(P)
    h.clearSent()
    h.setNow(START_TICK)
    const state = h.state(P)
    expect(state.class).toBe(PALADIN)
    expect(state.alignment).toBe(200)

    // ── 처치 tick ──
    killVictimInTick(h)
    const stateAfterKill = h.state(P)

    // ── 다음 tick ── 재조립 없이 크리처 tick만 돌린다.
    const bystander = h.creatureIn(h.arena, BYSTANDER)
    if (bystander === undefined) throw new Error('구경꾼이 방에 없다')
    expect(bystander.hpcur).toBe(bystander.hpmax)
    const hpBefore = bystander.hpcur
    h.clearSent()
    h.setNow(START_TICK + 1)
    combatRngScript.load([MISS, PLAYER_HIT, COUNTER_DAMAGE_ROLL, ...bonusRolls, NO_CRIT])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    const after = h.creatureIn(h.arena, BYSTANDER)
    if (after === undefined) throw new Error('구경꾼이 방에 없다')
    expect(h.logger.error).not.toHaveBeenCalled()
    return { h, state, stateAfterKill, damage: hpBefore - after.hpcur }
  }

  it('성향 -500 몬스터 처치로 300이 되면 같은 전투상태로 다음 자동 라운드 피해가 n + rng(1,3)이다', async () => {
    const { h, state, stateAfterKill, damage } = await paladinScenario(-500, [PALADIN_ROLL])

    // 적립: 200 - trunc(-500/5) = 300 — 라이브 문서와 등록 전투상태가 함께 바뀐다.
    expect(h.live(P).alignment).toBe(300)
    // 처치 전후 같은 전투상태 객체(새 객체로 교체하지 않는다)이고, 그 객체의 성향이 새 값이다.
    expect(stateAfterKill).toBe(state)
    expect(h.state(P)).toBe(state)
    expect(state.alignment).toBe(300)
    // 선행 보너스 갈래 — n + rng(1,3).
    expect(damage).toBe(expectedCounterDamage(state) + PALADIN_ROLL)
  })

  it('대조: 성향 0 몬스터 처치로 200에 머물면 같은 굴림에서 피해는 n이다(보정 굴림 없음)', async () => {
    const { h, state, stateAfterKill, damage } = await paladinScenario(0, [])

    expect(h.live(P).alignment).toBe(200)
    expect(stateAfterKill).toBe(state)
    expect(state.alignment).toBe(200)
    expect(damage).toBe(expectedCounterDamage(state))
  })
})

describe('처치 성향 적립 — 다음 tick MEAGGR 선공 후보(D6)', () => {
  it('성향 0 플레이어는 후보가 아니고, 성향 +1000 몬스터 처치로 -200이 된 뒤 다음 tick에 선공당한다', async () => {
    const aggressor = monster(AGGRESSOR, '악령', {
      flags: F_SET('0000000000000000', MEAGGR),
      dexterity: SEED_DEXTERITY,
    })
    const h = harness({
      arenaCreatures: [
        // 첫 tick에는 행동하지 않고 다음 tick에 처치된다.
        monster(VICTIM, '고블린', {
          hpcur: 1,
          alignment: 1000,
          enemies: [P],
          nextActionAt: START_TICK + 1,
        }),
        aggressor,
      ],
      seeds: [player(P, '갑돌', ARENA, { alignment: 0 })],
    })
    await h.enter(P)
    h.clearSent()
    h.setNow(START_TICK)
    // 레벨 게이트·민첩 회피 단축평가 전제 — MEAGGR 후보 여부가 성향 하나로만 갈린다.
    const state = h.state(P)
    expect(Math.trunc((state.level + 3) / 4)).toBeGreaterThanOrEqual(
      Math.trunc((aggressor.level + 3) / 4),
    )
    expect(aggressor.dexterity).toBeGreaterThanOrEqual(state.dexterity)
    expect(state.alignment).toBe(0)

    // ── 처치 전 tick ── 성향 0은 MEAGGR 후보가 아니다(굴림 0, 선공 없음).
    combatRngScript.load([])
    h.runCreatureTick()
    expect(combatRngScript.consumed()).toHaveLength(0)
    expect(h.eventsFor(P).filter((e) => e.type === 'combat:aggro')).toHaveLength(0)
    const idle = h.creatureIn(h.arena, AGGRESSOR)
    if (idle === undefined) throw new Error('선공 몬스터가 방에 없다')
    expect(idle.enemies).toEqual([])
    const aggressorNextAt = idle.nextActionAt
    if (aggressorNextAt === undefined) throw new Error('nextActionAt 미설정')
    // 처치 tick에는 선공 몬스터가 행동하지 않는다 — 선공 판정은 처치 다음 tick이다.
    expect(aggressorNextAt).toBeGreaterThan(START_TICK + 1)

    // ── 처치 tick ── 0 - trunc(1000/5) = -200.
    h.setNow(START_TICK + 1)
    killVictimInTick(h)
    expect(h.live(P).alignment).toBe(-200)
    expect(h.state(P)).toBe(state)
    expect(state.alignment).toBe(-200)

    // ── 다음 tick ── 재조립 없이 등록 전투상태의 새 성향으로 후보가 된다.
    h.clearSent()
    h.setNow(aggressorNextAt)
    combatRngScript.load([PICK_FIRST])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(h.eventsFor(P), 'combat:aggro').target).toEqual({ characterId: P, name: '갑돌' })
    expect(h.creatureIn(h.arena, AGGRESSOR)?.enemies).toEqual([P])
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
