import { describe, it, expect, vi } from 'vitest'
import type { CreatureInstance, ItemInstance, RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { MSUMMO } from '../world/hexFlags.js'
import type { CarryRoller } from '../world/creatureFactory.js'
import { createScriptedMrand } from '../world/scriptedMrand.testutil.js'
import { flagsHex, makeCreature, makeItem, makeRoom } from '../world/roomFixtures.testutil.js'
import { createCarryRoller } from '../items/carryRoll.js'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — MSUMMO 소환 소지품 굴림 seam.
 *
 * 묶음의 `carryRoller`가 사망 seam의 `creatureDeathDeps.carryRoller`로 전달돼 소환 몬스터가 소지품을
 * 굴리는지(값 ±10% 변동 `'jitter'`), 미지정이면 빈손인지를 고정한다. boot는 worldRuntime에 넘긴 것과
 * 같은 굴림기 인스턴스를 이 묶음에 싣는다(index.ts).
 */

const ROOM_ID = 100
const NOW_TICK = 7
const SUMMON_TEMPLATE_ID = 123
const LONGSWORD = 500
const CARRY_500 = [LONGSWORD, 0, 0, 0, 0, 0, 0, 0, 0, 0]

/** 금화 0·MNRGLD 없음·carry [500, 0×9] 소환 템플릿(id 123) 인덱스. 금화 0이라 금화 굴림이 없다. */
function makeSummonTemplates(): LiveWorldWiringBundle['spawnTemplates'] {
  return buildSpawnTemplateIndex([
    {
      id: SUMMON_TEMPLATE_ID,
      name: '부하',
      level: 2,
      hpmax: 8,
      mpmax: 0,
      dexterity: 10,
      gold: 0,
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
      carry: CARRY_500,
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

describe('MSUMMO 소환 소지품 seam (bundle.carryRoller)', () => {
  it("묶음의 carryRoller를 1회 'jitter'로 부르고 반환값을 소환 몬스터 inventory로 싣는다", () => {
    const items: ItemInstance[] = [makeItem(`${ROOM_ID}:c1:i0`, '장검')]
    const roller = vi.fn<CarryRoller>(() => items)
    const { bundle, room, dead } = makeFixture({ carryRoller: roller })

    createLiveWorldWiring(bundle).attackDeps.fireCreatureDeath(dead, room, NOW_TICK)

    const summoned = summonedIn(room)
    expect(roller).toHaveBeenCalledTimes(1)
    expect(roller.mock.calls[0]?.[0]).toEqual({
      carry: CARRY_500,
      creatureFlags: flagsHex(),
      creatureInstanceId: summoned.instanceId,
      valueMode: 'jitter',
    })
    expect(summoned.inventory).toBe(items)
  })

  it('carryRoller 미지정이면 소환 몬스터는 빈손이다', () => {
    const { bundle, room, dead } = makeFixture()

    createLiveWorldWiring(bundle).attackDeps.fireCreatureDeath(dead, room, NOW_TICK)

    expect(summonedIn(room).inventory).toEqual([])
  })

  it('실제 굴림기를 실으면 소환 몬스터가 값이 변동된 장검을 갖고 생긴다', () => {
    const m = createScriptedMrand([1, 0, 103])
    const roller = createCarryRoller(
      makeTemplateIndex([
        makeObjectTemplate({ objnum: LONGSWORD, name: '장검', value: 100, keys: ['장검', '검'] }),
      ]),
      m.rng,
    )
    const { bundle, room, dead } = makeFixture({ carryRoller: roller })

    createLiveWorldWiring(bundle).attackDeps.fireCreatureDeath(dead, room, NOW_TICK)

    const inventory = summonedIn(room).inventory
    expect(inventory).toHaveLength(1)
    expect(inventory[0]?.name).toBe('장검')
    expect(inventory[0]?.value).toBe(103)
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [90, 110, 103],
    ])
    expect(m.remaining()).toBe(0)
  })
})
