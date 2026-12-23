import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `castSupportLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  CAST_PASS,
  MISS,
  MONSTER_HIT,
  SHURTS,
  SHURTS_ROLL,
  SPELL_PICK,
  START_TICK,
  expectedMonsterDamage,
  monster,
  only,
  player,
  spellsWith,
  useTrackedHarness,
  type LiveWorldHarness,
  type RoundEvent,
} from './creatureTickLiveWorld.testutil.js'
import { MAGE } from '../combat/constants.js'
import { F_ISSET, F_SET, MBEFUD, MCHARM, MMAGIC } from '../world/hexFlags.js'
import { castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 디버프 효과 소비 라이브 통합 테스트(스펙 G4 효과 소비·Story 6) — 플레이어가 `progress:cast` 프로덕션 경로로
 * 건 혼동(MBEFUD)·이혼대법(MCHARM)을 기존 몬스터 라운드 소비처가 읽는지를 boot 순서 하네스로 관통한다.
 *
 * - 혼동: 몬스터 근접 피해가 `attackStats.monsterDamage`에서 `trunc(n/3)`이 된다. 기대값은 혼동 **전** 몬스터로
 *   `expectedMonsterDamage`를 구한 뒤 `/3`한다(혼동 걸린 몬스터로 구하면 프로덕션이 이미 `/3`해 이중 적용).
 * - 이혼대법: 적용되면 시전자 A의 매혹 목록에 몬스터 이름이 들어가고, 표적이 A인 몬스터 라운드는 시전 확률
 *   굴림·근접 명중 굴림을 소비한 뒤 시전하지 않고 빗나간다(매혹 억제, update.c:343-383). 이혼대법은 적대를
 *   등록하지 않으므로 몬스터에 `enemies: [A]`를 시드한다.
 * - 만료: 크리처 tick의 autonomic이 `befuddledUntil`·`charmedUntil`을 넘긴 시각에 flag를 지운 뒤 전투가 돈다.
 *   시전 핸들러의 `now`(하네스 단일 시계)와 autonomic의 `now`가 같은 출처라 만료 판정이 어긋나지 않는다.
 *
 * 공통 전제: 시전자 A(MAGE level 7, int bonus 0)·몬스터 VICTIM(비선공, level 3)이 ARENA에 있다.
 * 굴림 예산:
 * - 혼동 시전: spell_fail 1 + dice(2,6) 2 = 3 → `[1, 3, 4]`, dur 7.
 * - 이혼대법 시전: dur rng(1,30) 1 → `[10]`, dur 400.
 * - 몬스터 라운드(MMAGIC 아님): 근접 명중 1 + A 반격 빗맞음 1 = 2.
 * - 몬스터 라운드(MMAGIC·매혹 억제): 시전 확률 1 + 근접 명중 1(빗나감 처리) + A 반격 빗맞음 1 = 3.
 * - 몬스터 라운드(MMAGIC·시전): 시전 확률 1 + 주문 선택 1 + 삭풍 1d8 1 + A 반격 빗맞음 1 = 4(근접 스킵).
 */

const A = 'char-a'
const A_NAME = '시전자'
const VICTIM = `${ARENA}:c0`
const VICTIM_NAME = '고블린'
const CASTER_MP = 40

const BEFUDDLE_ROLLS = [1, 3, 4] as const
const BEFUDDLE_DUR = 7
const CHARM_ROLLS = [10] as const
const CHARM_DUR = 400

/** 근접 명중 + A 반격 빗맞음. */
const MELEE_ROUND = [MONSTER_HIT, MISS] as const
/** 시전 확률 통과 + 주문 선택 + 삭풍 피해 + A 반격 빗맞음(시전 성공 라운드는 근접을 건너뛴다). */
const CAST_ROUND = [CAST_PASS, SPELL_PICK, SHURTS_ROLL, MISS] as const
/** 매혹 억제 — 시전 확률 통과(억제) + 근접 명중(빗나감 처리) + A 반격 빗맞음. */
const CHARMED_ROUND = [CAST_PASS, MONSTER_HIT, MISS] as const

const harness = useTrackedHarness()

function caster(overrides: Partial<Character> = {}): Character {
  return player(A, A_NAME, ARENA, {
    class: MAGE,
    mpCurrent: CASTER_MP,
    spells: knownSpells(SPELL_NO.SBEFUD, SPELL_NO.SCHARM),
    ...overrides,
  })
}

/** 근접 전용 몬스터(MMAGIC 없음). */
function brute(): CreatureInstance {
  return monster(VICTIM, VICTIM_NAME)
}

/** 삭풍만 아는 MMAGIC 몬스터 — 이혼대법은 적대를 등록하지 않으므로 A를 적으로 시드한다. */
function sorcerer(): CreatureInstance {
  const base = monster(VICTIM, VICTIM_NAME)
  return monster(VICTIM, VICTIM_NAME, {
    flags: F_SET(base.flags, MMAGIC),
    spells: spellsWith(SHURTS),
    mpmax: 30,
    mpcur: 30,
    enemies: [A],
  })
}

async function enterArena(creature: CreatureInstance): Promise<LiveWorldHarness> {
  const h = harness({ arenaCreatures: [creature], seeds: [caster()] })
  await h.enter(A)
  h.clearSent()
  return h
}

/** wiring의 `castDeps`로 등록한 레지스트리에 시전 명령을 디스패치한다. */
function cast(h: LiveWorldHarness, command: ClientCommand): readonly ServerEvent[] {
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    cast: h.wiring.castDeps,
  })
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${A}`, characterId: A },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

function victimOf(h: LiveWorldHarness): CreatureInstance {
  const creature = h.creatureIn(h.arena, VICTIM)
  if (creature === undefined) throw new Error('VICTIM 없음')
  return creature
}

/** 굴림을 싣고 시전한 뒤 디버프가 applied로 걸렸는지와 굴림 소비·잔여 0을 단언한다. */
function castApplied(h: LiveWorldHarness, spellNo: number, rolls: readonly number[]): void {
  combatRngScript.load([...rolls])
  const events = cast(h, castCommand(nameOf(spellNo), { target: VICTIM_NAME }))
  expect(combatRngScript.consumed()).toHaveLength(rolls.length)
  expect(combatRngScript.remaining()).toBe(0)
  const castEvent = only(events, 'magic:cast')
  expect(castEvent).toMatchObject({ outcome: 'debuffed', resisted: false })
  h.clearSent()
}

/**
 * 시각을 `atLeast`와 몬스터 `nextActionAt` 중 늦은 쪽으로 옮기고 크리처 tick을 1회 돌린다. 굴림 소비 수와 잔여 0을
 * 단언한 뒤 A가 받은 `combat:round`를 돌려준다.
 */
function tickRound(h: LiveWorldHarness, atLeast: number, rolls: readonly number[]): RoundEvent {
  h.setNow(Math.max(atLeast, victimOf(h).nextActionAt ?? atLeast))
  combatRngScript.load([...rolls])
  h.runCreatureTick()
  expect(combatRngScript.consumed()).toHaveLength(rolls.length)
  expect(combatRngScript.remaining()).toBe(0)
  return only(h.eventsFor(A), 'combat:round')
}

// ── 혼동 ────────────────────────────────────────────────────────────────────

describe('혼동 효과 소비 — 몬스터 근접 피해 /3', () => {
  it('혼동 applied 뒤 첫 라운드: 근접 피해가 혼동 전 피해의 trunc(/3)이고 A의 HP가 그만큼 준다', async () => {
    const h = await enterArena(brute())
    // 기대값은 혼동 전 몬스터로 구한다(프로덕션이 MBEFUD면 이미 /3 — 이중 적용 방지).
    const unbefuddled = expectedMonsterDamage(victimOf(h), h.state(A))
    const expected = Math.trunc(unbefuddled / 3)
    expect(unbefuddled).toBeGreaterThanOrEqual(3)
    expect(expected).not.toBe(unbefuddled)

    castApplied(h, SPELL_NO.SBEFUD, BEFUDDLE_ROLLS)
    expect(F_ISSET(victimOf(h).flags, MBEFUD)).toBe(true)
    expect(victimOf(h).enemies).toEqual([A])
    expect(victimOf(h).befuddledUntil).toBe(START_TICK + BEFUDDLE_DUR)
    const hpBefore = h.state(A).hpCurrent

    const round = tickRound(h, START_TICK, MELEE_ROUND)

    expect(h.now()).toBeLessThanOrEqual(START_TICK + BEFUDDLE_DUR)
    expect(round.received).toEqual({
      kind: 'melee',
      hit: true,
      damage: expected,
      critical: false,
      fumble: false,
      expDrained: null,
    })
    expect(round.received).not.toMatchObject({ damage: unbefuddled })
    expect(hpBefore - h.state(A).hpCurrent).toBe(expected)
    // 틱이 엔트리를 교체하므로 다시 조회한다 — 타이머 안이라 flag 유지.
    expect(F_ISSET(victimOf(h).flags, MBEFUD)).toBe(true)
  })

  it('befuddledUntil을 넘긴 틱: autonomic이 MBEFUD를 지우고 그 틱 근접 피해는 /3 없는 값이다', async () => {
    const h = await enterArena(brute())
    const unbefuddled = expectedMonsterDamage(victimOf(h), h.state(A))
    expect(Math.trunc(unbefuddled / 3)).not.toBe(unbefuddled)

    castApplied(h, SPELL_NO.SBEFUD, BEFUDDLE_ROLLS)
    const until = victimOf(h).befuddledUntil
    expect(until).toBe(START_TICK + BEFUDDLE_DUR)
    const hpBefore = h.state(A).hpCurrent

    const round = tickRound(h, START_TICK + BEFUDDLE_DUR + 1, MELEE_ROUND)

    expect(h.now()).toBeGreaterThan(START_TICK + BEFUDDLE_DUR)
    expect(F_ISSET(victimOf(h).flags, MBEFUD)).toBe(false)
    expect(round.received).toEqual({
      kind: 'melee',
      hit: true,
      damage: unbefuddled,
      critical: false,
      fumble: false,
      expDrained: null,
    })
    expect(hpBefore - h.state(A).hpCurrent).toBe(unbefuddled)
  })
})

// ── 이혼대법 ────────────────────────────────────────────────────────────────

describe('이혼대법 효과 소비 — 매혹한 시전자 대상 시전·근접 억제', () => {
  it('대조(이혼대법 없음): 같은 틱에 시전 확률 굴림이 소비되고 received.kind는 cast다', async () => {
    const h = await enterArena(sorcerer())
    expect(F_ISSET(victimOf(h).flags, MCHARM)).toBe(false)

    const round = tickRound(h, START_TICK, CAST_ROUND)

    expect(round.received?.kind).toBe('cast')
  })

  it('이혼대법 applied: 시전자 표적에게 시전 확률·명중 굴림을 소비하고 시전 없이 빗나간다', async () => {
    const h = await enterArena(sorcerer())

    castApplied(h, SPELL_NO.SCHARM, CHARM_ROLLS)
    expect(F_ISSET(victimOf(h).flags, MCHARM)).toBe(true)
    expect(victimOf(h).charmedUntil).toBe(START_TICK + CHARM_DUR)
    expect(h.state(A).charmList).toEqual([VICTIM_NAME])
    const hpBefore = h.state(A).hpCurrent

    // 시전 확률 굴림이 통과(CAST_PASS)해도 시전하지 않고, 명중 굴림이 최댓값(MONSTER_HIT)이어도 빗나간다.
    // 큐가 정확히 소비되므로 두 굴림 모두 억제 여부와 무관하게 소비됨을 고정한다(D4).
    const round = tickRound(h, START_TICK, CHARMED_ROUND)

    expect(round.received).toEqual({
      kind: 'melee',
      hit: false,
      damage: 0,
      critical: false,
      fumble: false,
      expDrained: null,
    })
    expect(h.state(A).hpCurrent).toBe(hpBefore)
    expect(F_ISSET(victimOf(h).flags, MCHARM)).toBe(true)
  })

  it('charmedUntil을 넘긴 틱: autonomic이 MCHARM을 지우고 그 틱에 시전 확률 굴림이 다시 소비된다', async () => {
    const h = await enterArena(sorcerer())

    castApplied(h, SPELL_NO.SCHARM, CHARM_ROLLS)
    expect(victimOf(h).charmedUntil).toBe(START_TICK + CHARM_DUR)

    const round = tickRound(h, START_TICK + CHARM_DUR + 1, CAST_ROUND)

    expect(h.now()).toBeGreaterThan(START_TICK + CHARM_DUR)
    expect(F_ISSET(victimOf(h).flags, MCHARM)).toBe(false)
    expect(round.received?.kind).toBe('cast')
  })
})
