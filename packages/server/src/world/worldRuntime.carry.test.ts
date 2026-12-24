import { describe, it, expect, vi } from 'vitest'
import type { PermMonSlot, RoomNode } from 'shared'
import { createCarryRoller } from '../items/carryRoll.js'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import type { CarryRoller } from './creatureFactory.js'
import type { InvasionEvent } from './invasion.js'
import { makeItem } from './roomFixtures.testutil.js'
import { createScriptedMrand } from './scriptedMrand.testutil.js'
import { buildSpawnTemplateIndex, type SpawnTemplate } from './spawn.js'
import type { SpawnRng } from './randomSpawn.js'
import type { MoveActor } from './moveTypes.js'
import { createWorldRuntime } from './worldRuntime.js'

/**
 * 월드 런타임 소지품 굴림 주입 — 받은 굴림기 하나를 perm 리스폰(`'fixed'`)과 random 배회(`'jitter'`)에
 * 넘기고, 침공 슬롯에는 넘기지 않는다. 실제 굴림기로 두 경로의 값 변동 차이도 확인한다.
 */

// ── 픽스처(worldRuntime.test.ts 꼴) ────────────────────────────────────────────

const CARRY_500 = [500, 0, 0, 0, 0, 0, 0, 0, 0, 0]

function makeRoom(over: Partial<RoomNode> = {}): RoomNode {
  return {
    roomId: 8000,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set<string>(['p1']),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
    ...over,
  }
}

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
    flags: '0000000000000000',
    numwander: 1,
    carry: CARRY_500,
    ...over,
  }
}

function permSlot(over: Partial<PermMonSlot> = {}): PermMonSlot {
  return { interval: 100, ltime: 0, misc: 123, ...over }
}

function graphOf(...rooms: RoomNode[]): Map<number, RoomNode> {
  const g = new Map<number, RoomNode>()
  for (const r of rooms) g.set(r.roomId, r)
  return g
}

function slotNamed(runtime: ReturnType<typeof createWorldRuntime>, name: string) {
  const slot = runtime.slots.find((s) => s.name === name)
  if (slot === undefined) throw new Error(`${name} 슬롯이 조립되지 않았다`)
  return slot
}

const templates = () => buildSpawnTemplateIndex([template()])
const actor: MoveActor = { characterId: 'p1', currentRoomId: 8000 }
/** traffic 게이트 통과·첫 후보·그룹 크기 1. */
const firingSpawnRng: SpawnRng = { roll100: () => 1, pickIndex: () => 0, groupSize: () => 1 }
const EVENT: InvasionEvent = {
  id: 'e1',
  periodSec: 1,
  roomRange: { min: 8000, max: 8000 },
  mobRange: { min: 123, max: 123 },
  count: 1,
  broadcast: '침공!',
}

// ── 같은 spy 하나의 경로별 호출 ──────────────────────────────────────────────────

describe('createWorldRuntime — carryRoller 주입 경로', () => {
  it("같은 굴림기를 perm은 'fixed', random은 'jitter'로 부르고 침공에는 넘기지 않는다", () => {
    const room = makeRoom({
      permMon: [permSlot()],
      random: [123, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      traffic: 50,
    })
    const roller = vi.fn<CarryRoller>((input) => [
      makeItem(`${input.creatureInstanceId}:i0`, '장검'),
    ])
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 200,
      templates: templates(),
      events: [EVENT],
      carryRoller: roller,
      spawnRng: firingSpawnRng,
      invasionRng: (min) => min,
    })

    // (a) perm due 리스폰
    runtime.onRoomEntered(room, actor)
    expect(roller).toHaveBeenCalledTimes(1)
    expect(roller.mock.calls[0]?.[0]?.valueMode).toBe('fixed')

    // (b) random 배회 슬롯
    slotNamed(runtime, 'randomSpawn').run(200)
    expect(roller).toHaveBeenCalledTimes(2)
    expect(roller.mock.calls[1]?.[0]?.valueMode).toBe('jitter')

    // (c) 침공 슬롯 — 굴림기를 부르지 않고 침공 몬스터는 빈손이다
    const before = new Set(room.creatures)
    slotNamed(runtime, 'invasion:e1').run(200)
    expect(roller).toHaveBeenCalledTimes(2)
    const invaders = room.creatures.filter((c) => !before.has(c))
    expect(invaders).toHaveLength(1)
    expect(invaders[0]?.inventory).toEqual([])
  })
})

// ── 실제 굴림기로 값 변동 차이 ───────────────────────────────────────────────────

describe('createWorldRuntime — 실제 굴림기의 경로별 값 변동', () => {
  const objectTemplates = makeTemplateIndex([
    makeObjectTemplate({ objnum: 500, name: '장검', value: 100, adjustment: 0, pdice: 0 }),
  ])

  it('perm 리스폰은 값을 굴리지 않는다', () => {
    const m = createScriptedMrand([1, 0])
    const room = makeRoom({ permMon: [permSlot()] })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 200,
      templates: templates(),
      events: [],
      carryRoller: createCarryRoller(objectTemplates, m.rng),
    })

    runtime.onRoomEntered(room, actor)

    expect(room.creatures).toHaveLength(1)
    expect(room.creatures[0]?.inventory.map((it) => it.value)).toEqual([100])
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
  })

  it('random 배회는 값을 ±10% 범위에서 굴린다', () => {
    const m = createScriptedMrand([1, 0, 104])
    const room = makeRoom({ random: [123, 0, 0, 0, 0, 0, 0, 0, 0, 0], traffic: 50 })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 200,
      templates: templates(),
      events: [],
      carryRoller: createCarryRoller(objectTemplates, m.rng),
      spawnRng: firingSpawnRng,
    })

    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'randomSpawn').run(200)

    expect(room.creatures).toHaveLength(1)
    expect(room.creatures[0]?.inventory.map((it) => it.value)).toEqual([104])
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [90, 110, 104],
    ])
    expect(m.remaining()).toBe(0)
  })
})
