import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance } from 'shared'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { F_SET, PUPDMG } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { toCombatant, type Combatant } from './combatant.js'
import { CARETAKER, FIGHTER } from './constants.js'
import { seqRng } from './dice.testutil.js'
import { initiateAttack } from './initiateAttack.js'
import type { PlayerCombatState, WeaponDamage } from './playerState.js'
import { resolveAttack, type ResolveContext } from './resolveAttack.js'

/**
 * 타격마다 무기 숙련 성장을 알린다(command5.c:329-338) — `min(trunc(m·경험치/최대체력), 경험치)`이고 `m`은
 * 남은 체력에서 잘린 피해다.
 */

const HIT = 30
const NO_CRIT = 50
const NO_FUMBLE = 50
const NO_WEAR = 1
const DROP = 5

/** 주사위 없이 피해가 정해지는 창 — 힘 10 검사의 피해는 `pdice` 그대로다. */
function spear(damage: number): WeaponDamage {
  return { ndice: 0, sdice: 0, pdice: damage, adjustment: 0, proficiency: 0, proficiencyIndex: 3 }
}

function fighter(overrides: Partial<PlayerCombatState> = {}): PlayerCombatState {
  return {
    characterId: 'char-1',
    hpCurrent: 50,
    mpCurrent: 0,
    level: 10,
    class: FIGHTER,
    effectiveStrength: 10,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 0,
    thaco: 10,
    dexterity: 12,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: NO_FLAGS,
    alignment: 1,
    weapon: spear(10),
    nextAttackAt: 0,
    nextCastAt: 0,
    charmedUntil: 0,
    charmList: [],
    charmedPlayers: [],
    ...overrides,
  }
}

function goblin(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature('crt-1', '고블린', {
    hpmax: 100,
    hpcur: 100,
    armor: 0,
    thaco: 0,
    ndice: 0,
    sdice: 0,
    pdice: 5,
    experience: 333,
    ...overrides,
  })
}

type Grow = NonNullable<ResolveContext['growWeaponProficiency']>

function context(rolls: readonly number[], grow?: Grow): ResolveContext {
  return {
    rng: seqRng(rolls),
    room: makeRoom({ roomId: 50 }),
    now: 1000,
    fireCreatureDeath: () => undefined,
    firePlayerDeath: () => undefined,
    ledger: new Map<string, number>(),
    ...(grow !== undefined && { growWeaponProficiency: grow }),
  }
}

const WEAPON_HIT = [HIT, NO_CRIT, NO_FUMBLE, NO_WEAR]

function strike(
  attacker: Combatant,
  defender: Combatant,
  rolls: readonly number[] = WEAPON_HIT,
): ReturnType<typeof vi.fn<Grow>> {
  const grow = vi.fn<Grow>()
  resolveAttack(attacker, defender, context(rolls, grow))
  return grow
}

describe('resolveAttack — 무기 숙련 성장 통지', () => {
  it('준 피해 비율만큼의 경험치를 버림해 든 무기의 칸으로 알린다', () => {
    const grow = strike(toCombatant(fighter()), toCombatant(goblin()))

    expect(grow.mock.calls).toEqual([['char-1', 3, 33]])
  })

  it('남은 체력을 넘는 피해는 남은 체력으로 자른다', () => {
    const grow = strike(toCombatant(fighter()), toCombatant(goblin({ hpcur: 4 })))

    expect(grow.mock.calls).toEqual([['char-1', 3, 13]])
  })

  it('성장량은 몬스터 경험치를 넘지 않고, 최대체력 0은 1로 나눈다', () => {
    const grow = strike(toCombatant(fighter()), toCombatant(goblin({ hpmax: 0, hpcur: 100 })))

    expect(grow.mock.calls).toEqual([['char-1', 3, 333]])
  })

  it('다중 공격은 타격마다 한 번 알린다', () => {
    const attacker = fighter({ class: CARETAKER, flags: F_SET(NO_FLAGS, PUPDMG) })
    // 횟수 굴림 둘(0,3)·(1,4) — 뒤의 1이 타격을 하나 늘린다.
    const grow = strike(toCombatant(attacker), toCombatant(goblin()), [
      0,
      1,
      ...WEAPON_HIT,
      ...WEAPON_HIT,
    ])

    expect(grow).toHaveBeenCalledTimes(2)
  })

  it('빗맞으면 알리지 않는다', () => {
    expect(strike(toCombatant(fighter()), toCombatant(goblin()), [1])).not.toHaveBeenCalled()
  })

  it('무기를 떨어뜨리면 알리지 않는다', () => {
    const grow = strike(toCombatant(fighter()), toCombatant(goblin()), [HIT, NO_CRIT, DROP])

    expect(grow).not.toHaveBeenCalled()
  })

  it('맨손이면 알리지 않는다', () => {
    const attacker = toCombatant(fighter({ weapon: null }))

    expect(strike(attacker, toCombatant(goblin()), [HIT, 4, NO_CRIT])).not.toHaveBeenCalled()
  })

  it('사람을 맞히면 알리지 않는다', () => {
    const victim = toCombatant(fighter({ characterId: 'char-2' }))

    expect(strike(toCombatant(fighter()), victim)).not.toHaveBeenCalled()
    expect(victim.kind === 'player' && victim.state.hpCurrent).toBeLessThan(50)
  })

  it('몬스터의 공격은 알리지 않는다', () => {
    const victim = fighter()

    expect(strike(toCombatant(goblin()), toCombatant(victim), [20])).not.toHaveBeenCalled()
    expect(victim.hpCurrent).toBeLessThan(50)
  })

  it.each([
    ['경험치가 0', { experience: 0 }],
    ['경험치가 없음', { experience: undefined }],
    ['버림 결과가 0', { experience: 9 }],
  ])('성장량이 0이면 알리지 않는다 — %s', (_label, overrides) => {
    const grow = strike(toCombatant(fighter()), toCombatant(goblin(overrides)))

    expect(grow).not.toHaveBeenCalled()
  })

  it('통지를 넣지 않아도 타격은 그대로다', () => {
    const outcome = resolveAttack(
      toCombatant(fighter()),
      toCombatant(goblin()),
      context(WEAPON_HIT),
    )

    expect(outcome).toMatchObject({ hit: true, damage: 10 })
  })

  it('처치 타격에서는 사망 처리보다 먼저 알린다', () => {
    const order: string[] = []
    const attacker = toCombatant(fighter())
    if (attacker.kind !== 'player') throw new Error('공격자가 사람이 아니다')

    initiateAttack(attacker, toCombatant(goblin({ hpcur: 1 })), {
      ...context(WEAPON_HIT, () => order.push('grow')),
      fireCreatureDeath: () => order.push('death'),
    })

    expect(order).toEqual(['grow', 'death'])
  })
})
