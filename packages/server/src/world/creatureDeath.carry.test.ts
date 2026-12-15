import { describe, it, expect, vi } from 'vitest'
import type { CarryRoller } from './creatureFactory.js'
import { onCreatureDeath, onDeathSummon, type CreatureDeathDeps } from './creatureDeath.js'
import { F_SET, MSUMMO } from './hexFlags.js'
import { NO_FLAGS, makeCreature, makeItem, makeRoom } from './roomFixtures.testutil.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator, type SpawnTemplate } from './spawn.js'

/**
 * MSUMMO 소환 소지품 굴림 — 오라클 creature.c summon_crt는 값을 ±10% 변동하므로 굴림기에 `'jitter'`를
 * 넘긴다. `onCreatureDeath` 경유도 같다. 굴림기가 주입되지 않으면 빈손이다.
 */

const CARRY_500 = [500, 0, 0, 0, 0, 0, 0, 0, 0, 0]

function template(
  over: Partial<SpawnTemplate & { id: number }> = {},
): SpawnTemplate & { id: number } {
  return {
    id: 123,
    name: '부하몹',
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

/** MSUMMO·special 123 사망 몬스터가 있는 방. */
function deathScene() {
  const dead = makeCreature('50:c0', '소환사', {
    hpcur: 0,
    flags: F_SET(NO_FLAGS, MSUMMO),
    special: 123,
  })
  const room = makeRoom({ roomId: 50, occupants: new Set(['p1']), creatures: [dead] })
  return { dead, room }
}

function deps(room: ReturnType<typeof makeRoom>, carryRoller?: CarryRoller): CreatureDeathDeps {
  return {
    templates: buildSpawnTemplateIndex([template()]),
    alloc: createInstanceIdAllocator([room]),
    ...(carryRoller === undefined ? {} : { carryRoller }),
  }
}

describe('onDeathSummon — 소지품 굴림', () => {
  it("carryRoller를 1회 'jitter'로 부르고 반환값을 소환 몬스터 inventory로 싣는다", () => {
    const { dead, room } = deathScene()
    const items = [makeItem('50:c1:i0', '장검')]
    const roller = vi.fn<CarryRoller>(() => items)

    const summoned = onDeathSummon(dead, room, 200, deps(room, roller))

    expect(summoned).toHaveLength(1)
    expect(roller).toHaveBeenCalledTimes(1)
    expect(roller.mock.calls[0]?.[0]).toEqual({
      carry: CARRY_500,
      creatureFlags: NO_FLAGS,
      creatureInstanceId: summoned[0]?.instanceId,
      valueMode: 'jitter',
    })
    expect(summoned[0]?.inventory).toBe(items)
  })

  it('carryRoller가 없으면 소환 몬스터는 빈손이다', () => {
    const { dead, room } = deathScene()

    const summoned = onDeathSummon(dead, room, 200, deps(room))

    expect(summoned).toHaveLength(1)
    expect(summoned[0]?.inventory).toEqual([])
  })
})

describe('onCreatureDeath — 소환 소지품 굴림', () => {
  it("사망 처리 경유 소환도 carryRoller를 1회 'jitter'로 부르고 반환값을 싣는다", () => {
    const { dead, room } = deathScene()
    const items = [makeItem('50:c1:i0', '장검')]
    const roller = vi.fn<CarryRoller>(() => items)

    onCreatureDeath(dead, room, 200, deps(room, roller))

    expect(room.creatures).toHaveLength(1) // 사망 몬스터 제거, 소환 몬스터만 남는다
    const summoned = room.creatures[0]
    expect(roller).toHaveBeenCalledTimes(1)
    expect(roller.mock.calls[0]?.[0]?.valueMode).toBe('jitter')
    expect(roller.mock.calls[0]?.[0]?.creatureInstanceId).toBe(summoned?.instanceId)
    expect(summoned?.inventory).toBe(items)
  })

  it('carryRoller가 없으면 사망 처리 경유 소환 몬스터도 빈손이다', () => {
    const { dead, room } = deathScene()

    onCreatureDeath(dead, room, 200, deps(room))

    expect(room.creatures).toHaveLength(1)
    expect(room.creatures[0]?.inventory).toEqual([])
  })
})
