import { describe, it, expect, vi } from 'vitest'
import type { CarryRoller } from './creatureFactory.js'
import { createRandomSpawn, type SpawnRng } from './randomSpawn.js'
import { NO_FLAGS, makeItem, makeRoom } from './roomFixtures.testutil.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator, type SpawnTemplate } from './spawn.js'

/**
 * random 배회 소지품 굴림 — 오라클 update.c random 경로는 값을 ±10% 변동하므로 굴림기에 `'jitter'`를
 * 넘긴다. 그룹 스폰이면 마리마다 따로 굴린다. 굴림기가 주입되지 않으면 빈손이다.
 */

const CARRY_500 = [500, 0, 0, 0, 0, 0, 0, 0, 0, 0]

function template(
  over: Partial<SpawnTemplate & { id: number }> = {},
): SpawnTemplate & { id: number } {
  return {
    id: 13,
    name: '배회몹',
    level: 2,
    hpmax: 10,
    mpmax: 0,
    dexterity: 14,
    gold: 50,
    special: 0,
    armor: 0,
    thaco: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    flags: NO_FLAGS,
    numwander: 2,
    carry: CARRY_500,
    ...over,
  }
}

/** traffic 게이트 통과·첫 후보·그룹 크기 2. */
const firingRng: SpawnRng = { roll100: () => 1, pickIndex: () => 0, groupSize: () => 2 }

function wanderRoom() {
  return makeRoom({
    roomId: 50,
    occupants: new Set(['p1']),
    random: [13, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    traffic: 50,
  })
}

describe('createRandomSpawn — 소지품 굴림', () => {
  it("그룹 스폰이면 마리마다 carryRoller를 'jitter'로 부르고 각 반환값을 싣는다", () => {
    const room = wanderRoom()
    const roller = vi.fn<CarryRoller>((input) => [
      makeItem(`${input.creatureInstanceId}:i0`, '장검'),
    ])
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: buildSpawnTemplateIndex([template()]),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng,
      carryRoller: roller,
    })

    slot.run(0)

    expect(room.creatures).toHaveLength(2)
    expect(roller).toHaveBeenCalledTimes(2)
    const inputs = roller.mock.calls.map((call) => call[0])
    expect(inputs.map((i) => i.valueMode)).toEqual(['jitter', 'jitter'])
    expect(inputs.map((i) => i.carry)).toEqual([CARRY_500, CARRY_500])
    expect(inputs[0]?.creatureInstanceId).not.toBe(inputs[1]?.creatureInstanceId)
    expect(inputs.map((i) => i.creatureInstanceId)).toEqual(room.creatures.map((c) => c.instanceId))
    expect(room.creatures.map((c) => c.inventory.map((it) => it.instanceId))).toEqual([
      [`${room.creatures[0]?.instanceId}:i0`],
      [`${room.creatures[1]?.instanceId}:i0`],
    ])
  })

  it('carryRoller가 없으면 스폰 몬스터는 빈손이다', () => {
    const room = wanderRoom()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: buildSpawnTemplateIndex([template()]),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng,
    })

    slot.run(0)

    expect(room.creatures).toHaveLength(2)
    expect(room.creatures.map((c) => c.inventory)).toEqual([[], []])
  })
})
