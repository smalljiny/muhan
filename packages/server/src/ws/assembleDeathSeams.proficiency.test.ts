import { describe, expect, it, vi } from 'vitest'
import type { Character } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { SHARP, WIELD_SLOT } from '../items/taxonomy.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_SET, OCURSE } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { RSUVIV } from '../world/moveGates.js'
import { makeCreature, makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { assembleDeathSeams } from './assembleDeathSeams.js'

/**
 * 사망 seam의 숙련 손실 — 몬스터 사망·처치자 없는 사망·PvP가 라이브 문서, 저장 표시 문서, 다시 조립한
 * 전투상태에 같은 값을 남기고, 대련장(RSUVIV)에서는 갈래마다 숙련을 그대로 두는지 본다.
 *
 * 손실 뒤 경험치가 140만이 되도록 맞춰 combat.md "하향" 표의 "전환 뒤 경험치 140만" 줄을 기대값으로 쓴다.
 */

const VICTIM_ID = 'char-1'
const KILLER_ID = 'char-2'
const DEATH_ROOM_ID = 50
const REVIVE_ROOM_ID = 1008
const NOW = 500

const BEFORE = {
  weaponProficiency: [500_000, 20_000, 0, 0, 0],
  realm: [0, 0, 3_000_000, 0],
} satisfies Partial<Character>
const AFTER = {
  weaponProficiency: [78_212, 0, 0, 0, 0],
  realm: [0, 0, 1_322_818, 0],
} satisfies Partial<Character>

/** 저주받은 도라 죽어도 손에 남는다 — 부활 전투상태의 무기 환산값을 볼 수 있다. */
const cursedBlade = makeObjectInstance({
  _id: 'blade',
  name: '마검',
  type: SHARP,
  equipped: true,
  slot: WIELD_SLOT,
  ndice: 1,
  sdice: 6,
  flags: F_SET('0'.repeat(16), OCURSE),
})

function setup(character: Partial<Character>, flags?: number[]) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const logger = { error: vi.fn() }
  const markCharacterDirty = vi.fn<(characterId: string, character: Character) => void>()
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM_ID, name: '부활의 방' })
  const monster = makeCreature(`${DEATH_ROOM_ID}:c0`, '몹A', { enemies: [VICTIM_ID] })
  const room = makeRoom({
    roomId: DEATH_ROOM_ID,
    creatures: [monster],
    occupants: new Set([VICTIM_ID, KILLER_ID]),
    ...(flags !== undefined && { flags }),
  })
  const seams = assembleDeathSeams({
    liveRegistry,
    ledgers: createCreatureLedgers(),
    markCharacterDirty,
    creatureDeathDeps: {
      templates: buildSpawnTemplateIndex([]),
      alloc: createInstanceIdAllocator(),
    },
    logger,
    playerDeathDeps: {
      resolveRoom: (roomId) => (roomId === REVIVE_ROOM_ID ? reviveRoom : undefined),
      combatRegistry,
      onRoomEntered: vi.fn(),
      onRoomLeft: vi.fn(),
      markObjectDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
    },
  })
  const seed = makeCharacter({
    _id: VICTIM_ID,
    level: 20,
    currentRoom: DEATH_ROOM_ID,
    ...character,
  })
  const live = { character: seed, inventory: [cursedBlade] }
  liveRegistry.register(live)
  const dead = {
    ...assemblePlayerCombatState(live, composeCharacterFlags(seed, NOW)),
    hpCurrent: -3,
  }
  combatRegistry.register(dead)
  return { liveRegistry, combatRegistry, logger, markCharacterDirty, monster, room, dead, seams }
}

type Scene = ReturnType<typeof setup>

/** 죽는 갈래 — 경험치는 갈래의 손실을 거쳐 각각 140만(레벨 20)과 95000(레벨 15)이 되는 값이다. */
const BRANCHES = [
  {
    name: '몬스터 사망',
    experience: 1_500_000,
    lowExperience: 100_000,
    die: (s: Scene) => s.seams.firePlayerDeath(s.dead, s.room, NOW, s.monster),
  },
  {
    name: '처치자 없는 사망',
    experience: 1_500_000,
    lowExperience: 100_000,
    die: (s: Scene) => s.seams.firePlayerDeath(s.dead, s.room, NOW),
  },
  {
    name: 'PvP 사망',
    experience: 1_400_000,
    lowExperience: 95_000,
    die: (s: Scene) => s.seams.firePvpDeath(s.dead, s.room, NOW, KILLER_ID),
  },
] as const

/** 저장 표시가 정확히 1회임을 확인하고 그 문서를 돌려준다. */
function savedOnce(s: Scene): Character | undefined {
  expect(s.markCharacterDirty).toHaveBeenCalledTimes(1)
  return s.markCharacterDirty.mock.calls[0]?.[1]
}

describe.each(BRANCHES)('사망 숙련 손실 — $name', ({ experience, lowExperience, die }) => {
  it('라이브 문서·저장 표시 문서·새 전투상태가 줄어든 같은 값이다', () => {
    const s = setup({ ...BEFORE, experience })
    expect(s.dead.weapon?.proficiency).toBe(85)

    die(s)

    const expected = { ...AFTER, experience: 1_400_000 }
    expect(s.liveRegistry.get(VICTIM_ID)?.character).toMatchObject(expected)
    expect(savedOnce(s)).toMatchObject(expected)
    const combat = s.combatRegistry.get(VICTIM_ID)
    // 78212의 검사 환산값 — 60 + trunc((78212 − 31214) × 10 / (167000 − 31214)).
    expect(combat?.weapon?.proficiency).toBe(63)
    expect(combat?.realm).toEqual(AFTER.realm)
    expect(s.logger.error).not.toHaveBeenCalled()
  })

  it('맨손 환산값도 줄어든 봉 칸을 따른다', () => {
    const s = setup({
      level: 15,
      experience: lowExperience,
      weaponProficiency: [0, 0, 300_000, 0, 0],
    })
    expect(s.dead.bareHandProficiency).toBe(80)

    die(s)

    // 한 칸에만 값이 있으면 9가 남을 때까지 빠지므로 95000 + 1024 + 9다.
    expect(s.liveRegistry.get(VICTIM_ID)?.character.weaponProficiency).toEqual([0, 0, 96_033, 0, 0])
    expect(s.combatRegistry.get(VICTIM_ID)?.bareHandProficiency).toBe(64)
  })

  it('대련장이면 숙련과 환산값이 그대로다', () => {
    const s = setup({ ...BEFORE, experience }, roomFlags(RSUVIV))

    die(s)

    const expected = { ...BEFORE, experience: 1_400_000 }
    expect(s.liveRegistry.get(VICTIM_ID)?.character).toMatchObject(expected)
    expect(savedOnce(s)).toMatchObject(expected)
    const combat = s.combatRegistry.get(VICTIM_ID)
    expect(combat?.weapon?.proficiency).toBe(85)
    expect(combat?.realm).toEqual(BEFORE.realm)
  })
})
