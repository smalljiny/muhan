import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance } from 'shared'
import { createCombatTick, type CastSpellSeam, type CombatTickDeps } from './combatTick.js'
import type { PlayerCombatState } from './playerState.js'
import { MBRETH, MCHARM, MENEDR, MMAGIC } from '../world/hexFlags.js'
import {
  collectReports,
  flagsWith,
  makeCreature,
  makeDeps,
  makePlayer,
  makeRoom,
} from './combatTick.testutil.js'

/** 경험치 흡수 seam — 근접이 굴린 흡수량을 반격과 사망보다 먼저 넘기고 실제로 뺀 양을 보고한다. */

/** 몬스터 근접 명중 굴림과 최솟값(빗맞음). */
const HIT = 15
const MISS = 1
/** MENEDR 게이트 `rng(1,100) < 10`의 경계. */
const GATE_PASS = 9
const GATE_FAIL = 10
/** 레벨 3 몬스터는 q=1이라 흡수량이 5 + `rng(1,5)`다. */
const DRAIN_ROLL = 3
const ROLLED = 8
const MELEE_DAMAGE = 5
/** 명중 → 게이트 → 흡수량 → 근접 피해. */
const DRAINING_MELEE = [HIT, GATE_PASS, DRAIN_ROLL, MELEE_DAMAGE] as const
/** 반격 명중 → 피해 5 → 크리 없음 → 불발 없음 → 내구도. */
const COUNTER = [20, 5, 50, 50, 2] as const
/** 반격 쿨다운이 오지 않은 시각. */
const NOT_YET = 5000

type Drain = NonNullable<CombatTickDeps['drainExperience']>

interface Scenario {
  readonly rolls: readonly number[]
  readonly player?: Partial<PlayerCombatState>
  readonly creature?: Partial<CreatureInstance>
  readonly castSpell?: CastSpellSeam
  /** `null`이면 seam을 주입하지 않는다. */
  readonly drained?: number | null
}

/** 라운드 하나를 돌리고 seam·사망의 실행 순서를 그때까지 쓴 굴림 수와 함께 돌려준다. */
function runRound({ rolls, player = {}, creature = {}, castSpell, drained = ROLLED }: Scenario) {
  const events: string[] = []
  const drain = vi.fn<Drain>(() => {
    events.push(`drain@${vi.mocked(harness.deps.rng).mock.calls.length}`)
    return drained ?? 0
  })
  const { reports, onRoundResolved } = collectReports()
  const harness = makeDeps(rolls, {
    onRoundResolved,
    ...(castSpell === undefined ? {} : { castSpell }),
    ...(drained === null ? {} : { drainExperience: drain }),
  })
  const deps: CombatTickDeps = {
    ...harness.deps,
    fireCreatureDeath: () => events.push('creatureDeath'),
    firePlayerDeath: () => events.push('playerDeath'),
  }
  const target = makePlayer(player)
  const attacker = makeCreature({ enemies: ['p1'], flags: flagsWith(MENEDR), ...creature })
  harness.registry.register(target)

  createCombatTick(deps)(attacker, makeRoom(['p1']))

  const rng = vi.mocked(harness.deps.rng).mock.calls
  expect(rng).toHaveLength(rolls.length)
  expect(reports).toHaveLength(1)
  return { drain, events, report: reports[0], rng, target, attacker }
}

describe('createCombatTick — 경험치 흡수 발동', () => {
  it('표적 id와 굴린 양으로 한 번, 반격 굴림보다 먼저 부른다', () => {
    const { drain, events, report } = runRound({ rolls: [...DRAINING_MELEE, ...COUNTER] })

    expect(drain.mock.calls).toEqual([['p1', ROLLED]])
    expect(events).toEqual([`drain@${DRAINING_MELEE.length}`])
    expect(report?.counters).toHaveLength(1)
  })

  it.each([ROLLED, 3, 0])('보고서에 실제로 뺀 양 %i을 싣는다', (drained) => {
    const { report } = runRound({ rolls: [...DRAINING_MELEE, ...COUNTER], drained })
    expect(report?.expDrained).toBe(drained)
  })

  it('반격으로 몬스터가 죽은 라운드에도 몬스터 사망보다 먼저 부른다', () => {
    const { events, report } = runRound({
      rolls: [...DRAINING_MELEE, ...COUNTER],
      creature: { hpcur: 1 },
    })
    expect(events).toEqual([`drain@${DRAINING_MELEE.length}`, 'creatureDeath'])
    expect(report).toMatchObject({ monsterDied: true, expDrained: ROLLED })
  })

  it('표적이 죽는 라운드에도 사망 seam보다 먼저 부른다', () => {
    const { events, report } = runRound({
      rolls: [...DRAINING_MELEE, ...COUNTER],
      player: { hpCurrent: 1 },
    })
    expect(events).toEqual([`drain@${DRAINING_MELEE.length}`, 'playerDeath'])
    expect(report).toMatchObject({ playerDeaths: ['p1'], expDrained: ROLLED })
  })
})

describe('createCombatTick — 흡수가 발동하지 않는 라운드', () => {
  const lethalCast: CastSpellSeam = (_caster, target, ctx) => {
    ctx.firePlayerDeath(target, ctx.room, ctx.now)
    return 'cast'
  }
  const waiting = { nextAttackAt: NOT_YET }

  it.each<[string, Scenario]>([
    ['게이트 실패', { rolls: [HIT, GATE_FAIL, MELEE_DAMAGE], player: waiting }],
    ['빗맞음', { rolls: [MISS], player: waiting }],
    [
      '브레스',
      // 명중 → 브레스 게이트 → 화염 피해. 흡수 게이트는 굴리지 않는다.
      { rolls: [HIT, 1, 2], player: waiting, creature: { flags: flagsWith(MBRETH, MENEDR) } },
    ],
    [
      '시전',
      {
        rolls: [1],
        player: waiting,
        creature: { flags: flagsWith(MMAGIC, MENEDR) },
        castSpell: () => 'cast',
      },
    ],
    [
      '시전 치사',
      { rolls: [1], creature: { flags: flagsWith(MMAGIC, MENEDR) }, castSpell: lethalCast },
    ],
    [
      '매혹',
      {
        rolls: [HIT],
        player: { ...waiting, charmList: ['고블린'] },
        creature: { flags: flagsWith(MCHARM, MENEDR) },
      },
    ],
    ['사망 취소 표적', { rolls: [HIT], player: { hpCurrent: 0 } }],
  ])('%s — 부르지 않고 null로 보고한다', (_name, scenario) => {
    const { drain, report } = runRound(scenario)
    expect(drain).not.toHaveBeenCalled()
    expect(report?.expDrained).toBeNull()
  })
})

describe('createCombatTick — 흡수 seam 미주입', () => {
  it('발동해도 null이고, 굴림과 라운드 결과는 주입했을 때와 같다', () => {
    const rolls = [...DRAINING_MELEE, ...COUNTER]
    const without = runRound({ rolls, drained: null })
    const withSeam = runRound({ rolls })

    expect(without.report?.expDrained).toBeNull()
    expect(without.rng).toEqual(withSeam.rng)
    expect(without.target).toEqual(withSeam.target)
    expect(without.attacker).toEqual(withSeam.attacker)
  })
})
