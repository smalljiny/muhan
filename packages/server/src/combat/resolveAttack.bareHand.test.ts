import { describe, it, expect } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { toCombatant } from './combatant.js'
import { seqRng } from './dice.testutil.js'
import type { PlayerCombatState } from './playerState.js'
import { resolveAttack, type AttackOutcome } from './resolveAttack.js'

/**
 * 맨손 공격의 숙련 — 치명타 판정은 봉 숙련을 나눗수로 나눈 값을 쓴다(player.c:1061). 피해식에는
 * 숙련 항이 없고, 떨어뜨릴 무기가 없어 떨어뜨림은 일어나지 않는다(command5.c:299-300).
 */

const CLASS_FIGHTER = 4 // 나눗수 20, 자기 주사위 1d5
const HIT = 30
const DICE = 4
const CRIT_MULTIPLIER = 3

function bareHanded(overrides: Partial<PlayerCombatState>): PlayerCombatState {
  return {
    characterId: 'char-1',
    hpCurrent: 50,
    mpCurrent: 0,
    level: 10,
    class: CLASS_FIGHTER,
    effectiveStrength: 10,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 0,
    thaco: 10,
    dexterity: 12,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: '',
    alignment: 1,
    weapon: null,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmedUntil: 0,
    charmList: [],
    charmedPlayers: [],
    ...overrides,
  }
}

function makeCreature(): CreatureInstance {
  return {
    instanceId: 'crt-1',
    templateId: null,
    name: '고블린',
    level: 3,
    hpmax: 100,
    hpcur: 100,
    mpmax: 0,
    mpcur: 0,
    dexterity: 12,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 10,
    ndice: 1,
    sdice: 6,
    pdice: 0,
    realm: [0, 0, 0, 0],
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    flags: '',
    enemies: [],
    inventory: [],
  }
}

const ROOM: RoomNode = {
  roomId: 50,
  name: '방',
  shortDesc: '',
  longDesc: '',
  exits: [],
  items: [],
  flags: [0, 0, 0, 0, 0, 0, 0, 0],
  occupants: new Set<string>(),
  creatures: [],
  permMon: [],
  random: [],
  traffic: 0,
}

/** 정해진 굴림으로 한 번 때린다. 굴림이 더 필요하면 seqRng가 던진다. */
function strike(overrides: Partial<PlayerCombatState>, rolls: readonly number[]): AttackOutcome {
  return resolveAttack(toCombatant(bareHanded(overrides)), toCombatant(makeCreature()), {
    rng: seqRng(rolls),
    room: ROOM,
    now: 1000,
    fireCreatureDeath: () => undefined,
    firePlayerDeath: () => undefined,
    ledger: new Map<string, number>(),
  })
}

describe('resolveAttack — 맨손 봉 숙련', () => {
  it('치명타 굴림이 봉 숙련 ÷ 나눗수 이하면 치명타다', () => {
    const outcome = strike({ bareHandProficiency: 40 }, [HIT, DICE, 2, CRIT_MULTIPLIER])

    expect(outcome).toMatchObject({ critical: true, damage: DICE * CRIT_MULTIPLIER })
  })

  it('경계 바로 위 굴림은 치명타가 아니다', () => {
    expect(strike({ bareHandProficiency: 40 }, [HIT, DICE, 3])).toMatchObject({ critical: false })
  })

  it('나눗셈은 버림이다 — 19%는 0과 같다', () => {
    expect(strike({ bareHandProficiency: 19 }, [HIT, DICE, 1])).toMatchObject({ critical: false })
  })

  it('필드가 없으면 0과 같다', () => {
    const rolls = [HIT, DICE, 1]

    expect(strike({}, rolls)).toEqual(strike({ bareHandProficiency: 0 }, rolls))
    expect(strike({}, rolls).critical).toBe(false)
  })

  it.each([0, 100])(
    '환산값 %i에서도 떨어뜨리지 않고 굴림도 더 쓰지 않는다',
    (bareHandProficiency) => {
      const outcome = strike({ bareHandProficiency }, [HIT, DICE, 6])

      expect(outcome.fumble).toBe(false)
      expect(outcome.messageInputs.attacks[0]?.weaponDropped).toBe(false)
    },
  )

  it('맨손 피해식에는 숙련 항이 없다', () => {
    expect(strike({ bareHandProficiency: 100 }, [HIT, DICE, 100]).damage).toBe(DICE)
  })
})
