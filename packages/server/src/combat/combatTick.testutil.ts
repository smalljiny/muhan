import { vi } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import type { CombatTickDeps, CastSpellSeam, CombatRoundReport } from './combatTick.js'
import { createCombatRegistry, type CombatRegistry } from './combatRegistry.js'
import type { PlayerCombatState } from './playerState.js'
import type { DamageLedger } from './enmity.js'
import { seqRng } from './dice.testutil.js'
import { F_SET } from '../world/hexFlags.js'

/**
 * createCombatTick 테스트 공용 픽스처 — combatTick.test.ts·combatTick.aggro.test.ts·combatTick.autoFlee.test.ts·
 * combatTick.expDrain.test.ts가 함께 쓴다.
 */

export const ZERO_FLAGS = '0000000000000000'
export function flagsWith(...bits: readonly number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), ZERO_FLAGS)
}

/** class=4(fighter), effectiveStrength=10(bonusOf=0), 무기 1d6 proficiency=0로 산술을 투명하게 유지. */
export function makePlayer(overrides: Partial<PlayerCombatState> = {}): PlayerCombatState {
  return {
    characterId: 'p1',
    hpCurrent: 50,
    mpCurrent: 0,
    level: 10,
    class: 4,
    effectiveStrength: 10,
    effectiveIntelligence: 10,
    piety: 0,
    armor: 70,
    thaco: 10,
    dexterity: 12,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    flags: '',
    alignment: 1,
    weapon: { ndice: 1, sdice: 6, pdice: 0, adjustment: 0, proficiency: 0 },
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
    ...overrides,
  }
}

export function makeCreature(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return {
    instanceId: 'm1',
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
    ...overrides,
  }
}

export function makeRoom(
  occupantIds: readonly string[] = [],
  over: Partial<RoomNode> = {},
): RoomNode {
  return {
    roomId: 50,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set<string>(occupantIds),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
    ...over,
  }
}

export type DeathCall = readonly [unknown, RoomNode, number]

export interface DepsHarness {
  readonly deps: CombatTickDeps
  readonly registry: CombatRegistry
  readonly ledger: DamageLedger
  readonly creatureDeaths: DeathCall[]
  readonly playerDeaths: DeathCall[]
}

export function makeDeps(
  values: readonly number[],
  opts: {
    now?: number
    clock?: { now: number }
    castSpell?: CastSpellSeam
    ledgers?: CombatTickDeps['ledgers']
    onRoundResolved?: CombatTickDeps['onRoundResolved']
    onAggro?: CombatTickDeps['onAggro']
    currentFlags?: CombatTickDeps['currentFlags']
    autoFlee?: CombatTickDeps['autoFlee']
    drainExperience?: CombatTickDeps['drainExperience']
  } = {},
): DepsHarness {
  const registry = createCombatRegistry()
  const ledger: DamageLedger = new Map<string, number>()
  const creatureDeaths: DeathCall[] = []
  const playerDeaths: DeathCall[] = []
  const clock = opts.clock ?? { now: opts.now ?? 1000 }
  const deps: CombatTickDeps = {
    // 굴림 소비 횟수를 단언할 수 있도록 spy로 감싼다(seqRng 순서·예산은 그대로).
    rng: vi.fn(seqRng(values)),
    registry,
    ledgers: opts.ledgers ?? { for: () => ledger },
    fireCreatureDeath: (dead, r, n) => {
      creatureDeaths.push([dead, r, n])
    },
    firePlayerDeath: (dead, r, n) => {
      playerDeaths.push([dead, r, n])
    },
    now: () => clock.now,
    ...(opts.castSpell !== undefined ? { castSpell: opts.castSpell } : {}),
    ...(opts.onRoundResolved !== undefined ? { onRoundResolved: opts.onRoundResolved } : {}),
    ...(opts.onAggro !== undefined ? { onAggro: opts.onAggro } : {}),
    ...(opts.currentFlags !== undefined ? { currentFlags: opts.currentFlags } : {}),
    ...(opts.autoFlee !== undefined ? { autoFlee: opts.autoFlee } : {}),
    ...(opts.drainExperience !== undefined ? { drainExperience: opts.drainExperience } : {}),
  }
  return { deps, registry, ledger, creatureDeaths, playerDeaths }
}

/** 보고 수집기 — onRoundResolved로 넘어온 보고서를 순서대로 쌓는다. */
export function collectReports(): {
  readonly reports: CombatRoundReport[]
  readonly onRoundResolved: (report: CombatRoundReport) => void
} {
  const reports: CombatRoundReport[] = []
  return { reports, onRoundResolved: (report) => reports.push(report) }
}
