import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { FakeClock } from '../util/clock.testutil.js'
import { WorldClock } from './worldClock.js'
import {
  createRandomSpawn,
  defaultSpawnRng,
  RANDOM_SPAWN_INTERVAL_SEC,
  RPLWAN,
  type SpawnRng,
} from './randomSpawn.js'
import {
  buildSpawnTemplateIndex,
  createInstanceIdAllocator,
  type SpawnTemplate,
  type SpawnTemplateIndex,
} from './spawn.js'
import { setFlag } from './door.js'
import type { OnRoomChanged } from './roomChangedBinding.js'
import type { OnCreatureWandered } from './wanderNoticeBinding.js'
import { fromTemplate, defaultCreatureRng } from './creatureFactory.js'

function template(over: Partial<SpawnTemplate & { id: number }> = {}): SpawnTemplate & { id: number } {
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
    flags: '0000000000000000',
    numwander: 1,
    ...over,
  }
}

function makeRoom(over: Partial<RoomNode> = {}): RoomNode {
  return {
    roomId: 50,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set(['p1']),
    creatures: [],
    permMon: [],
    random: [13, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    traffic: 50,
    ...over,
  }
}

/** 결정적 실행 rng — traffic 게이트 통과(roll100=1), 첫 후보(0), 그룹 크기=max. */
function firingRng(over: Partial<SpawnRng> = {}): SpawnRng {
  return { roll100: () => 1, pickIndex: () => 0, groupSize: (max) => max, ...over }
}

const idx = () => buildSpawnTemplateIndex([template()])

describe('createRandomSpawn — 슬롯 계약', () => {
  it("name='randomSpawn', intervalSec=20", () => {
    const slot = createRandomSpawn({ rooms: () => [], templates: idx(), alloc: createInstanceIdAllocator() })
    expect(slot.name).toBe('randomSpawn')
    expect(slot.intervalSec).toBe(RANDOM_SPAWN_INTERVAL_SEC)
    expect(slot.intervalSec).toBe(20)
  })
})

describe('traffic 게이트', () => {
  it('roll100 > traffic면 스폰하지 않는다', () => {
    const room = makeRoom({ traffic: 50 })
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ roll100: () => 51 }), // 51 > 50 → 스킵
    })
    slot.run(20)
    expect(room.creatures).toHaveLength(0)
  })

  it('roll100 ≤ traffic면 후보를 스폰한다', () => {
    const room = makeRoom({ traffic: 50 })
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ roll100: () => 50 }), // 50 ≤ 50 → 통과
    })
    slot.run(20)
    expect(room.creatures).toHaveLength(1)
    expect(room.creatures[0]?.name).toBe('배회몹')
    expect(room.creatures[0]?.templateId).toBe(13)
  })

  it('기본 rng는 조용하다(traffic 게이트 항상 실패)', () => {
    const room = makeRoom({ traffic: 100 })
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
    })
    slot.run(20)
    expect(room.creatures).toHaveLength(0)
    expect(defaultSpawnRng.roll100()).toBe(101)
  })

  it('기본 rng 스텁은 결정적이다(pickIndex=0·groupSize=1)', () => {
    expect(defaultSpawnRng.pickIndex(10)).toBe(0)
    expect(defaultSpawnRng.groupSize(5)).toBe(1)
  })
})

describe('후보 선택', () => {
  it('random[pickedIndex]가 0(빈 슬롯)이면 스킵한다', () => {
    const room = makeRoom({ random: [0, 13, 0, 0, 0, 0, 0, 0, 0, 0] })
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ pickIndex: () => 0 }), // random[0]=0 → 스킵
    })
    slot.run(20)
    expect(room.creatures).toHaveLength(0)
  })

  it('알 수 없는 템플릿 몬스터 번호는 스킵한다', () => {
    const room = makeRoom({ random: [999, 0, 0, 0, 0, 0, 0, 0, 0, 0] })
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
    })
    slot.run(20)
    expect(room.creatures).toHaveLength(0)
  })
})

describe('그룹 크기', () => {
  it('RPLWAN 방은 방 플레이어 수만큼(mrand(1,count_ply))', () => {
    const room = makeRoom({ occupants: new Set(['p1', 'p2', 'p3']) })
    setFlag(room.flags, RPLWAN)
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ groupSize: (max) => max }), // max=occupants.size=3
    })
    slot.run(20)
    expect(room.creatures).toHaveLength(3)
  })

  it('RPLWAN 아니고 numwander>1이면 mrand(1,numwander)', () => {
    const room = makeRoom()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: buildSpawnTemplateIndex([template({ numwander: 3 })]),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ groupSize: (max) => max }), // max=3
    })
    slot.run(20)
    expect(room.creatures).toHaveLength(3)
  })

  it('RPLWAN 아니고 numwander≤1이면 1마리', () => {
    const room = makeRoom()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: buildSpawnTemplateIndex([template({ numwander: 1 })]),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ groupSize: (max) => max }),
    })
    slot.run(20)
    expect(room.creatures).toHaveLength(1)
  })
})

describe('이름 순서 삽입(add_crt_rom)', () => {
  it('기존 몬스터 뒤 끝에 붙지 않고 이름 순서 자리에 들어간다', () => {
    // '하마'(C7CF…)가 '배회몹'(B9E8…)보다 바이트로 크므로 새 몬스터는 그 앞에 들어간다.
    const hippoIdx = buildSpawnTemplateIndex([template({ id: 7, name: '하마' })])
    const hippo = fromTemplate(7, 50, 0, defaultCreatureRng, hippoIdx)
    if (hippo === undefined) throw new Error('fixture')
    const room = makeRoom({ creatures: [hippo] })
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
    })
    slot.run(20)
    expect(room.creatures.map((c) => c.name)).toEqual(['배회몹', '하마'])
  })
})

describe('스폰 몬스터 타이머 초기화', () => {
  it('nextActionAt=now+cadence·lastScavengeAt·lastWanderAt=now', () => {
    const room = makeRoom()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(), // dex 14 → cadence 3
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
    })
    slot.run(100)
    const c = room.creatures[0]
    expect(c?.nextActionAt).toBe(103) // 100 + cadence(14)=3
    expect(c?.lastScavengeAt).toBe(100)
    expect(c?.lastWanderAt).toBe(100)
  })
})

describe('D7 monotonic idx + rng seam', () => {
  it('그룹 스폰이 monotonic idx를 발급한다(충돌 없음)', () => {
    const room = makeRoom()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: buildSpawnTemplateIndex([template({ numwander: 3 })]),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ groupSize: (max) => max }),
    })
    slot.run(20)
    const ids = room.creatures.map((c) => c.instanceId)
    expect(new Set(ids).size).toBe(3)
    expect(ids).toEqual(['50:c0', '50:c1', '50:c2'])
  })

  it('carry/gold 랜덤화가 주입 creatureRng seam으로 위임된다', () => {
    const room = makeRoom()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
      creatureRng: () => 9,
    })
    slot.run(20)
    expect(room.creatures[0]?.gold).toBe(9)
  })
})

describe('WorldClock 통합(FakeClock 기반)', () => {
  it('20초마다 실행된다', () => {
    const clock = new FakeClock()
    const world = new WorldClock({ clock })
    const room = makeRoom()
    world.register(
      createRandomSpawn({
        rooms: () => [room],
        templates: idx(),
        alloc: createInstanceIdAllocator([room]),
        rng: firingRng(),
      }),
    )
    world.start()
    clock.tick(19)
    expect(room.creatures).toHaveLength(0) // 아직 20초 미도래
    clock.tick(1) // tickSec 20
    expect(room.creatures).toHaveLength(1)
  })
})

describe('onRoomChanged 방 표시 변화 통지', () => {
  it('그룹 스폰이어도 방당 1회, push가 끝난 방으로 호출한다', () => {
    const room = makeRoom()
    const sizeAtCall: number[] = []
    const onRoomChanged = vi.fn<OnRoomChanged>((r) => {
      sizeAtCall.push(r.creatures.length)
    })
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: buildSpawnTemplateIndex([template({ numwander: 3 })]),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
      onRoomChanged,
    })

    slot.run(20)

    expect(room.creatures).toHaveLength(3)
    expect(onRoomChanged).toHaveBeenCalledTimes(1)
    expect(onRoomChanged.mock.calls[0]?.[0]).toBe(room)
    expect(sizeAtCall).toEqual([3])
  })

  it('스폰한 방마다 1회씩 통지한다', () => {
    const a = makeRoom({ roomId: 50 })
    const b = makeRoom({ roomId: 51 })
    const onRoomChanged = vi.fn<OnRoomChanged>()
    const slot = createRandomSpawn({
      rooms: () => [a, b],
      templates: idx(),
      alloc: createInstanceIdAllocator([a, b]),
      rng: firingRng(),
      onRoomChanged,
    })

    slot.run(20)

    expect(onRoomChanged.mock.calls.map(([r]) => r)).toEqual([a, b])
  })

  it('traffic 게이트 실패면 통지하지 않는다', () => {
    const room = makeRoom({ traffic: 50 })
    const onRoomChanged = vi.fn<OnRoomChanged>()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ roll100: () => 51 }),
      onRoomChanged,
    })

    slot.run(20)

    expect(onRoomChanged).not.toHaveBeenCalled()
  })

  it('빈 후보 슬롯이면 통지하지 않는다', () => {
    const room = makeRoom({ random: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })
    const onRoomChanged = vi.fn<OnRoomChanged>()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
      onRoomChanged,
    })

    slot.run(20)

    expect(onRoomChanged).not.toHaveBeenCalled()
  })

  it('알 수 없는 템플릿이면 통지하지 않는다', () => {
    const room = makeRoom({ random: [99, 0, 0, 0, 0, 0, 0, 0, 0, 0] })
    const onRoomChanged = vi.fn<OnRoomChanged>()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
      onRoomChanged,
    })

    slot.run(20)

    expect(onRoomChanged).not.toHaveBeenCalled()
  })

  it('훅 미주입이면 기존 동작 그대로 스폰하고 throw하지 않는다', () => {
    const room = makeRoom()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
    })

    expect(() => slot.run(20)).not.toThrow()
    expect(room.creatures).toHaveLength(1)
  })
})

describe('onCreatureWandered 배회 등장 통지', () => {
  /** 3마리 그룹 템플릿. `missing`번째(0부터) 개체를 만들 때의 조회만 `undefined`를 준다. */
  function groupIndexMissing(...missing: number[]): SpawnTemplateIndex {
    const base = buildSpawnTemplateIndex([template({ numwander: 3 })])
    // 첫 조회는 run이 그룹 크기를 정할 때 하고, 그 뒤로 개체마다 한 번씩 조회한다.
    let lookups = -1
    return new Proxy(base, {
      get(target, prop) {
        if (prop !== 'get') return Reflect.get(target, prop, target) as unknown
        return (id: number) => {
          const creatureNo = lookups
          lookups += 1
          return missing.includes(creatureNo) ? undefined : target.get(id)
        }
      },
    })
  }

  it('여러 마리가 나타나도 한 번 부르고, 처음 넣은 개체와 넣은 수를 넘긴다', () => {
    // 같은 이름의 몬스터가 이미 있어, 새로 넣은 개체는 배열의 첫 원소가 아니다.
    const existing = fromTemplate(13, 50, 0, defaultCreatureRng, idx())
    if (existing === undefined) throw new Error('fixture')
    const room = makeRoom({ creatures: [existing] })
    const onCreatureWandered = vi.fn<OnCreatureWandered>()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: buildSpawnTemplateIndex([template({ numwander: 3 })]),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
      onCreatureWandered,
    })

    slot.run(20)

    expect(room.creatures.map((c) => c.instanceId)).toEqual(['50:c0', '50:c1', '50:c2', '50:c3'])
    expect(onCreatureWandered).toHaveBeenCalledTimes(1)
    expect(onCreatureWandered.mock.calls[0]?.[0]).toBe(room)
    expect(onCreatureWandered.mock.calls[0]?.[1]).toBe(room.creatures[1])
    expect(onCreatureWandered.mock.calls[0]?.[2]).toEqual({ change: 'arrived', count: 3 })
  })

  it.each([
    { label: '가운데 개체', missing: [1], count: 2, first: '50:c0' },
    { label: '첫 개체', missing: [0], count: 2, first: '50:c1' },
  ])(
    '그룹에서 $label가 만들어지지 않으면 굴린 크기가 아니라 실제로 넣은 수를 넘긴다',
    ({ missing, count, first }) => {
      const room = makeRoom()
      const onCreatureWandered = vi.fn<OnCreatureWandered>()
      const slot = createRandomSpawn({
        rooms: () => [room],
        templates: groupIndexMissing(...missing),
        alloc: createInstanceIdAllocator([room]),
        rng: firingRng(),
        onCreatureWandered,
      })

      slot.run(20)

      expect(room.creatures).toHaveLength(count)
      expect(onCreatureWandered).toHaveBeenCalledTimes(1)
      expect(onCreatureWandered.mock.calls[0]?.[1].instanceId).toBe(first)
      expect(onCreatureWandered.mock.calls[0]?.[2]).toEqual({ change: 'arrived', count })
    },
  )

  it('그룹이 하나도 만들어지지 않으면 부르지 않는다', () => {
    const room = makeRoom()
    const onCreatureWandered = vi.fn<OnCreatureWandered>()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: groupIndexMissing(0, 1, 2),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
      onCreatureWandered,
    })

    slot.run(20)

    expect(room.creatures).toHaveLength(0)
    expect(onCreatureWandered).not.toHaveBeenCalled()
  })

  it('traffic 게이트 실패면 부르지 않는다', () => {
    const room = makeRoom({ traffic: 50 })
    const onCreatureWandered = vi.fn<OnCreatureWandered>()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng({ roll100: () => 51 }),
      onCreatureWandered,
    })

    slot.run(20)

    expect(onCreatureWandered).not.toHaveBeenCalled()
  })

  it('빈 후보 슬롯이면 부르지 않는다', () => {
    const room = makeRoom({ random: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })
    const onCreatureWandered = vi.fn<OnCreatureWandered>()
    const slot = createRandomSpawn({
      rooms: () => [room],
      templates: idx(),
      alloc: createInstanceIdAllocator([room]),
      rng: firingRng(),
      onCreatureWandered,
    })

    slot.run(20)

    expect(onCreatureWandered).not.toHaveBeenCalled()
  })

  it('방마다 onRoomChanged보다 먼저 부른다', () => {
    const a = makeRoom({ roomId: 50 })
    const b = makeRoom({ roomId: 51 })
    const order: string[] = []
    const slot = createRandomSpawn({
      rooms: () => [a, b],
      templates: idx(),
      alloc: createInstanceIdAllocator([a, b]),
      rng: firingRng(),
      onCreatureWandered: (r) => order.push(`wandered:${r.roomId}`),
      onRoomChanged: (r) => order.push(`changed:${r.roomId}`),
    })

    slot.run(20)

    expect(order).toEqual(['wandered:50', 'changed:50', 'wandered:51', 'changed:51'])
  })
})
