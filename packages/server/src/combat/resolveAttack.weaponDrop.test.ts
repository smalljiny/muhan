import { describe, it, expect, vi } from 'vitest'
import { class_stats, proficDivisorOf, UP_DMG_DICE_BONUS } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { flagsHex, makeCreature, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { OALCRT, OCURSE, PUPDMG } from '../world/hexFlags.js'
import { toCombatant } from './combatant.js'
import { makePlayer } from './combatTick.testutil.js'
import { SUB_DM } from './constants.js'
import { spyRng } from './dice.testutil.js'
import type { PlayerCombatState, WeaponDamage } from './playerState.js'
import { resolveAttack, type AttackOutcome, type ResolveContext } from './resolveAttack.js'

/** 무기를 떨어뜨린 타격은 주입한 함수를 부르고, 남은 타격은 바뀐 전투 상태로 싸운다(command5.c:302-313). */

type DropWeapon = NonNullable<ResolveContext['dropWeapon']>

const HIT = 20
const DICE = 4
const NO_CRIT = 50
const NO_FUMBLE = 50
const DROP = 5
const NO_WEAR = 1
/** 횟수 굴림 — 레벨 107에서 타격이 둘이 된다. */
const TWO_STRIKES = [2, 2]

const HIT_RANGE = [1, 30]
const WEAPON_DICE_RANGE = [1, 6]
const PERCENT_RANGE = [1, 100]
const WEAR_RANGE = [0, 3]
const COUNT_RANGES = [
  [0, 3],
  [1, 4],
]
const DROP_STRIKE_RANGES = [HIT_RANGE, WEAPON_DICE_RANGE, PERCENT_RANGE, PERCENT_RANGE]

const SWORD: WeaponDamage = {
  ndice: 1,
  sdice: 6,
  pdice: 0,
  adjustment: 0,
  proficiency: 0,
  proficiencyIndex: 1,
}
const DROPPED = makeObjectInstance({ _id: 'sword-1' })

function fighter(overrides: Partial<PlayerCombatState> = {}): PlayerCombatState {
  return makePlayer({ level: 107, thaco: 15, armor: 0, flags: NO_FLAGS, weapon: SWORD, ...overrides })
}

function multiAttacker(): PlayerCombatState {
  return fighter({ class: SUB_DM, flags: flagsHex(PUPDMG) })
}

interface StrikeResult {
  readonly outcome: AttackOutcome
  readonly rolled: readonly (readonly number[])[]
  readonly grow: ReturnType<typeof vi.fn>
}

function strike(
  state: PlayerCombatState,
  rolls: readonly number[],
  dropWeapon?: DropWeapon,
): StrikeResult {
  const { rng, calls } = spyRng(rolls)
  const grow = vi.fn()
  const goblin = makeCreature('crt-1', '고블린', {
    hpmax: 100,
    hpcur: 100,
    armor: 0,
    experience: 333,
  })
  const outcome = resolveAttack(toCombatant(state), toCombatant(goblin), {
    rng,
    room: makeRoom({ roomId: 50 }),
    now: 1000,
    fireCreatureDeath: () => undefined,
    firePlayerDeath: () => undefined,
    ledger: new Map<string, number>(),
    growWeaponProficiency: grow,
    ...(dropWeapon !== undefined && { dropWeapon }),
  })
  return { outcome, rolled: calls, grow }
}

describe('resolveAttack — 무기 떨굼 함수', () => {
  it('떨어뜨린 타격에서 공격자의 전투 상태 객체로 한 번 부르고 돌려받은 문서를 싣는다', () => {
    const state = fighter()
    const dropWeapon = vi.fn<DropWeapon>(() => DROPPED)

    const { outcome, rolled, grow } = strike(state, [HIT, DICE, NO_CRIT, DROP], dropWeapon)

    expect(dropWeapon).toHaveBeenCalledTimes(1)
    expect(dropWeapon.mock.calls[0]?.[0]).toBe(state)
    expect(outcome.droppedWeapon).toBe(DROPPED)
    expect(outcome).toMatchObject({ hit: true, fumble: true, damage: 0 })
    expect(rolled).toEqual(DROP_STRIKE_RANGES)
    expect(grow).not.toHaveBeenCalled()
  })

  it('다중공격의 남은 타격은 맨손 주사위와 바뀐 명중 수치를 쓴다', () => {
    const state = multiAttacker()
    const dropWeapon = vi.fn<DropWeapon>((attacker) => {
      attacker.weapon = null
      attacker.thaco = 5
      return DROPPED
    })
    const bareDice = class_stats[SUB_DM]!
    const bareRolls = new Array<number>(bareDice.ndice).fill(1)
    // 둘째 명중 굴림 8은 처음 명중 수치 15로는 빗나가고 바뀐 5로는 맞는다.
    const rolls = [...TWO_STRIKES, HIT, DICE, NO_CRIT, DROP, 8, ...bareRolls, NO_CRIT]
    const levelBonus = Math.trunc((state.level + 3) / 4)

    const { outcome, rolled, grow } = strike(state, rolls, dropWeapon)

    expect(rolled).toEqual([
      ...COUNT_RANGES,
      ...DROP_STRIKE_RANGES,
      HIT_RANGE,
      ...bareRolls.map(() => [1, bareDice.sdice]),
      PERCENT_RANGE,
    ])
    expect(outcome.messageInputs.attacks).toMatchObject([
      { hit: true, damage: 0, weaponDropped: true, durabilityHit: false },
      {
        hit: true,
        damage: bareDice.ndice + bareDice.pdice + UP_DMG_DICE_BONUS + levelBonus,
        weaponDropped: false,
        durabilityHit: false,
      },
    ])
    expect(dropWeapon).toHaveBeenCalledTimes(1)
    expect(outcome.droppedWeapon).toBe(DROPPED)
    expect(grow).not.toHaveBeenCalled()
  })

  it('다중공격의 남은 타격은 맨손 숙련으로 치명타를 판정한다', () => {
    // 맨손의 치명타 기준은 2, 무기의 기준은 0이라 굴림 2는 맨손일 때만 치명타다.
    const state = { ...multiAttacker(), bareHandProficiency: 2 * proficDivisorOf(SUB_DM) }
    const dropWeapon: DropWeapon = (attacker) => {
      attacker.weapon = null
      return DROPPED
    }
    const bareRolls = new Array<number>(class_stats[SUB_DM]!.ndice).fill(1)
    const rolls = [...TWO_STRIKES, HIT, DICE, 2, DROP, HIT, ...bareRolls, 2, 3]

    const { outcome } = strike(state, rolls, dropWeapon)

    expect(outcome.messageInputs.attacks).toMatchObject([
      { critical: false, weaponDropped: true },
      { critical: true, weaponDropped: false },
    ])
  })

  it.each<[string, DropWeapon | undefined]>([
    ['함수가 없으면', undefined],
    ['함수가 undefined를 돌려주면', () => undefined],
  ])('%s 무기를 든 채 남은 타격까지 진행한다', (_label, dropWeapon) => {
    const rolls = [
      ...TWO_STRIKES,
      ...[HIT, DICE, NO_CRIT, DROP],
      ...[HIT, DICE, NO_CRIT, NO_FUMBLE, NO_WEAR],
    ]

    const { outcome, rolled } = strike(multiAttacker(), rolls, dropWeapon)

    expect(outcome.droppedWeapon).toBeNull()
    expect(outcome.messageInputs.attacks).toMatchObject([
      { weaponDropped: true, damage: 0 },
      { weaponDropped: false, damage: DICE },
    ])
    expect(rolled).toEqual([
      ...COUNT_RANGES,
      ...DROP_STRIKE_RANGES,
      ...DROP_STRIKE_RANGES,
      WEAR_RANGE,
    ])
  })

  it.each<[string, WeaponDamage, readonly number[]]>([
    ['빗나간 공격', SWORD, [1]],
    ['떨어뜨리지 않은 공격', SWORD, [HIT, DICE, NO_CRIT, NO_FUMBLE, NO_WEAR]],
    ['치명타', { ...SWORD, flags: flagsHex(OALCRT) }, [HIT, DICE, NO_CRIT, 3, NO_WEAR]],
    [
      '저주받은 무기(OCURSE)',
      { ...SWORD, flags: flagsHex(OCURSE) },
      [HIT, DICE, NO_CRIT, DROP, NO_WEAR],
    ],
  ])('%s에서는 부르지 않는다', (_label, weapon, rolls) => {
    const dropWeapon = vi.fn<DropWeapon>(() => DROPPED)

    const { outcome } = strike(fighter({ weapon }), rolls, dropWeapon)

    expect(dropWeapon).not.toHaveBeenCalled()
    expect(outcome.droppedWeapon).toBeNull()
  })
})
