import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { MSUMMO } from '../world/hexFlags.js'
import { flagsHex, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — MSUMMO 소환 금화 seam(스펙 G4).
 *
 * 묶음의 `creatureRng`가 사망 seam의 `creatureDeathDeps.rng`로 전달돼 소환 몬스터 금화를 랜덤화하는지,
 * 미지정이면 템플릿 금화가 그대로 유지되는지(identity 기본값)를 고정한다. boot는 worldRuntime에 넘긴 것과
 * 같은 `creatureRng` 인스턴스를 이 묶음에 싣는다(index.ts).
 */

const ROOM_ID = 100
const NOW_TICK = 7
const SUMMON_TEMPLATE_ID = 123
const TEMPLATE_GOLD = 100

/** 금화 100·MNRGLD 없음 소환 템플릿(id 123) 인덱스. */
function makeSummonTemplates(): LiveWorldWiringBundle['spawnTemplates'] {
  return buildSpawnTemplateIndex([
    {
      id: SUMMON_TEMPLATE_ID,
      name: '부하',
      level: 2,
      hpmax: 8,
      mpmax: 0,
      dexterity: 10,
      gold: TEMPLATE_GOLD,
      special: 0,
      armor: 0,
      thaco: 20,
      ndice: 1,
      sdice: 4,
      pdice: 0,
      flags: flagsHex(),
      spells: '0'.repeat(32),
      class: 0,
      intelligence: 10,
      piety: 10,
      experience: 5,
      alignment: 0,
      keys: [],
      numwander: 1,
    },
  ])
}

interface Fixture {
  readonly bundle: LiveWorldWiringBundle
  readonly room: RoomNode
  readonly dead: CreatureInstance
}

/** MSUMMO·special 123 몬스터가 있는 방과, 그 방을 실은 묶음을 조립한다. */
function makeFixture(overrides: Partial<LiveWorldWiringBundle> = {}): Fixture {
  const dead = makeCreature(`${ROOM_ID}:c0`, '소환사', {
    flags: flagsHex(MSUMMO),
    special: SUMMON_TEMPLATE_ID,
    enemies: [],
  })
  const room = makeRoom({ roomId: ROOM_ID, creatures: [dead] })
  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map<number, RoomNode>([[ROOM_ID, room]]),
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: () => Promise.resolve(null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: makeSummonTemplates(),
    alloc: createInstanceIdAllocator([room]),
    markDirty: vi.fn(),
    markDirtyRelocating: vi.fn(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now: () => NOW_TICK,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn() },
    ...overrides,
  }
  return { bundle, room, dead }
}

function summonedIn(room: RoomNode): CreatureInstance {
  const summoned = room.creatures.find((c) => c.templateId === SUMMON_TEMPLATE_ID)
  if (summoned === undefined) throw new Error('소환 몬스터가 생기지 않았다')
  return summoned
}

describe('MSUMMO 소환 금화 seam (bundle.creatureRng)', () => {
  it('묶음의 creatureRng가 소환 몬스터 금화에 적용된다', () => {
    const { bundle, room, dead } = makeFixture({ creatureRng: (base) => base * 2 })

    createLiveWorldWiring(bundle).attackDeps.fireCreatureDeath(dead, room, NOW_TICK)

    expect(summonedIn(room).gold).toBe(TEMPLATE_GOLD * 2)
  })

  it('creatureRng 미지정이면 템플릿 금화를 그대로 유지한다(identity 기본값)', () => {
    const { bundle, room, dead } = makeFixture()

    createLiveWorldWiring(bundle).attackDeps.fireCreatureDeath(dead, room, NOW_TICK)

    expect(summonedIn(room).gold).toBe(TEMPLATE_GOLD)
  })
})
