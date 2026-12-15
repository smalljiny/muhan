import { describe, it, expect, vi } from 'vitest'
import type { PermMonSlot } from 'shared'
import type { CarryRoller } from './creatureFactory.js'
import { F_ISSET, MPERMT } from './hexFlags.js'
import { NO_FLAGS, makeItem, makeRoom } from './roomFixtures.testutil.js'
import {
  buildSpawnTemplateIndex,
  createInstanceIdAllocator,
  respawnPermCreatures,
  type SpawnTemplate,
} from './spawn.js'

/**
 * perm 리스폰 소지품 굴림 — 오라클 room.c perm 경로는 값 변동이 없으므로 굴림기에 `'fixed'`를 넘긴다.
 * 굴림기가 주입되지 않으면 빈손이다.
 */

const CARRY_500 = [500, 0, 0, 0, 0, 0, 0, 0, 0, 0]

function template(
  over: Partial<SpawnTemplate & { id: number }> = {},
): SpawnTemplate & { id: number } {
  return {
    id: 123,
    name: '고정몹',
    level: 4,
    hpmax: 20,
    mpmax: 0,
    dexterity: 14,
    gold: 100,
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
    numwander: 1,
    carry: CARRY_500,
    ...over,
  }
}

/** due 슬롯 1개(ltime 0 + interval 100 ≤ now 200)를 가진 방. */
function dueRoom() {
  const slot: PermMonSlot = { interval: 100, ltime: 0, misc: 123 }
  return makeRoom({ roomId: 50, permMon: [slot] })
}

describe('respawnPermCreatures — 소지품 굴림', () => {
  it("carryRoller를 1회 'fixed'로 부르고 반환값을 스폰 몬스터 inventory로 싣는다", () => {
    const room = dueRoom()
    const items = [makeItem('50:c0:i0', '장검')]
    const roller = vi.fn<CarryRoller>(() => items)
    const templates = buildSpawnTemplateIndex([template()])

    const spawned = respawnPermCreatures(room, 200, {
      templates,
      alloc: createInstanceIdAllocator([room]),
      carryRoller: roller,
    })

    expect(spawned).toHaveLength(1)
    const creature = spawned[0]
    expect(roller).toHaveBeenCalledTimes(1)
    expect(roller.mock.calls[0]?.[0]).toEqual({
      carry: CARRY_500,
      creatureFlags: NO_FLAGS, // MPERMT 세팅 전 템플릿 flags
      creatureInstanceId: creature?.instanceId,
      valueMode: 'fixed',
    })
    expect(creature?.instanceId).toBe('50:c0')
    expect(F_ISSET(creature?.flags ?? '', MPERMT)).toBe(true)
    expect(creature?.inventory).toBe(items)
  })

  it('carryRoller가 없으면 스폰 몬스터는 빈손이다', () => {
    const room = dueRoom()
    const spawned = respawnPermCreatures(room, 200, {
      templates: buildSpawnTemplateIndex([template()]),
      alloc: createInstanceIdAllocator([room]),
    })

    expect(spawned).toHaveLength(1)
    expect(spawned[0]?.inventory).toEqual([])
  })
})
