import { afterEach, describe, it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  serverEventSchema,
  type CreatureInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { RawItem } from '../world/itemInstance.js'
import type { EmbeddedCreatureSource } from '../world/creatureFactory.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { buildSpawnTemplateIndex } from '../world/spawn.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createScriptedMrand, type ScriptedMrand } from '../world/scriptedMrand.testutil.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { F_ISSET, F_SET, MSUMMO, MTRADE, OCONTN, OPERMT } from '../world/hexFlags.js'
import { createCarryRoller } from '../items/carryRoll.js'
import { OENCHA, ORENCH } from '../items/flags.js'
import { CONTAINER, MONEY } from '../items/taxonomy.js'
import { pickupTransition } from '../items/flagTransitions.js'
import type { ObjectTemplate } from '../items/objectTemplate.js'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 몬스터 처치 뒤 소지품 드롭·줍기 통합 테스트(#225, spec G5·§3.5).
 *
 * 실제 조립을 소켓 없이 관통한다: 임시 `rooms.json` → `loadWorldGraph`(내장 소지품이 실제 로더 경로를 탄다)
 * → `createWorldRuntime`(perm 리스폰에 실제 굴림기) → 라이브 묶음 → `createLiveWorldWiring` → 진입(`hydrate`·
 * `place`) → 사망 seam(`attackDeps.fireCreatureDeath`) → `getDeps`로 등록한 `item:get` 디스패치.
 *
 * 굴림은 결정적 `createScriptedMrand` 큐 하나로 perm·소환 굴림기를 모두 몰고, 소비 기록을 `[min, max, value]`로
 * 고정한다. 방에는 MGUARD 몬스터를 두지 않고, 줍는 아이템은 무게 2 이하라 무게·가드 거부가 끼지 않는다.
 */

const ROOM = 300
const CHAR = 'char-inv-drop'
const START_GOLD = 100
const NOW = 200

// ── 디스크 산출물 픽스처 ─────────────────────────────────────────────────────────────────────

/** raw 아이템(rooms.json `items[]`·몬스터 `inventory[]` 형태). 필요한 속성만 덮어쓴다. */
function rawItem(name: string, overrides: Partial<RawItem> = {}): RawItem {
  return {
    name,
    description: '',
    keys: [],
    type: 5,
    value: 0,
    weight: 1,
    adjustment: 0,
    shotsmax: 0,
    shotscur: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    armor: 0,
    wearflag: 0,
    magicpower: 0,
    magicrealm: 0,
    special: 0,
    questnum: 0,
    flags: NO_FLAGS,
    contains: [],
    ...overrides,
  }
}

type RawMonster = EmbeddedCreatureSource & { rom_num: number }

/** raw 내장 몬스터. 기본은 금화 0·플래그 없음(MGUARD 아님)·빈손. */
function rawMonster(name: string, overrides: Partial<RawMonster> = {}): RawMonster {
  return {
    name,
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
    flags: NO_FLAGS,
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 10,
    piety: 10,
    experience: 5,
    alignment: 0,
    keys: [],
    inventory: [],
    rom_num: ROOM,
    ...overrides,
  }
}

interface RawRoomInput {
  readonly monsters?: readonly RawMonster[]
  readonly permMon?: ReadonlyArray<{ interval: number; ltime: number; misc: number }>
}

/** raw 방(rooms.json 엔트리). 방 id는 ROOM 하나다. */
function rawRoom(input: RawRoomInput): Record<string, unknown> {
  return {
    id: ROOM,
    name: '시험장',
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    exits: [],
    items: [],
    monsters: input.monsters ?? [],
    perm_mon: input.permMon ?? [],
    random: [],
    traffic: 0,
    short_desc: '시험장이다',
    long_desc: '몬스터를 처치하는 시험장이다.',
  }
}

type RawCreatureTemplate = Parameters<typeof buildSpawnTemplateIndex>[0][number]

/** 금화 0·MNRGLD 없음 스폰 템플릿. `carry`는 첫 슬롯만 채운 길이 10 배열이다. */
function spawnTemplate(id: number, name: string, firstSlot: number): RawCreatureTemplate {
  return {
    id,
    name,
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
    carry: [firstSlot, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  }
}

// ── 조립 헬퍼 ───────────────────────────────────────────────────────────────────────────────

interface WorldInput {
  readonly rooms: readonly Record<string, unknown>[]
  readonly spawnTemplates?: readonly RawCreatureTemplate[]
  readonly objectTemplates?: readonly ObjectTemplate[]
  readonly mrandValues?: readonly number[]
}

interface TestWorld {
  readonly room: RoomNode
  readonly m: ScriptedMrand
  readonly bundle: LiveWorldWiringBundle
  enter(): Promise<void>
  kill(creature: CreatureInstance): void
  get(target: string, id: string): readonly ServerEvent[]
  inventory(): readonly ObjectInstance[]
}

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.clearAllMocks()
})

/** 임시 data/world 루트에 rooms.json을 써서 실제 로더로 그래프를 만든다. */
function loadGraphFrom(rooms: readonly Record<string, unknown>[]): Map<number, RoomNode> {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-inv-drop-'))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(rooms))
  return loadWorldGraph(dir)
}

function buildWorld(input: WorldInput): TestWorld {
  const graph = loadGraphFrom(input.rooms)
  const room = graph.get(ROOM)
  if (room === undefined) throw new Error('시험 방이 로드되지 않았다')
  const m = createScriptedMrand(input.mrandValues ?? [])
  const carryRoller = createCarryRoller(makeTemplateIndex(input.objectTemplates ?? []), m.rng)
  const now = (): number => NOW
  const worldRuntime = createWorldRuntime(graph, {
    now,
    templates: buildSpawnTemplateIndex(input.spawnTemplates ?? []),
    events: [],
    carryRoller,
  })
  const character = makeCharacter({ _id: CHAR, currentRoom: ROOM, gold: START_GOLD })
  const bundle: LiveWorldWiringBundle = {
    worldGraph: graph,
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: () => Promise.resolve(character),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    markDirty: vi.fn(),
    markDirtyRelocating: vi.fn(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now,
    onRoomEntered: worldRuntime.onRoomEntered,
    onRoomLeft: worldRuntime.onRoomLeft,
    logger: { warn: vi.fn(), error: vi.fn() },
    carryRoller,
  }
  const wiring = createLiveWorldWiring(bundle)
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    get: wiring.getDeps,
  })

  return {
    room,
    m,
    bundle,
    async enter() {
      const live = await wiring.liveWorldBinding.entry.hydrate(CHAR)
      wiring.liveWorldBinding.entry.place(live)
    },
    kill(creature) {
      wiring.attackDeps.fireCreatureDeath(creature, room, now())
    },
    get(target, id) {
      const result = dispatch(
        registry,
        { type: 'item:get', target, id },
        { accountId: `acct-${CHAR}`, characterId: CHAR },
        createPermissivePermissionAdapter(),
      )
      for (const event of result.events) {
        expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
      }
      return result.events
    },
    inventory() {
      const live = bundle.liveRegistry.get(CHAR)
      if (live === undefined) throw new Error('라이브 캐릭터가 등록되지 않았다')
      return live.inventory
    },
  }
}

function creatureNamed(room: RoomNode, name: string): CreatureInstance {
  const found = room.creatures.find((c) => c.name === name)
  if (found === undefined) throw new Error(`${name} 몬스터가 방에 없다`)
  return found
}

function ownedNamed(world: TestWorld, name: string): ObjectInstance {
  const found = world.inventory().find((o) => o.name === name)
  if (found === undefined) throw new Error(`${name} 소유 문서가 없다`)
  return found
}

function floorFlags(room: RoomNode, name: string): string {
  const found = room.items.find((i) => i.name === name)
  if (found === undefined) throw new Error(`${name}이(가) 바닥에 없다`)
  return found.flags
}

function itemIds(room: RoomNode): string[] {
  return room.items.map((i) => i.instanceId)
}

/** 일반 아이템 줍기가 성공했을 때 본인이 받는 이벤트 순서. */
const PICKUP_EVENTS = ['item:got', 'inventory:added', 'world:room']
/** 임무 물건을 처음 주웠을 때 본인이 받는 이벤트 순서. */
const QUEST_PICKUP_EVENTS = [
  'item:got',
  'inventory:added',
  'quest:completed',
  'character:stats',
  'world:room',
]

// ── 내장 일반 아이템 ──────────────────────────────────────────────────────────────────────────

describe('내장 소지품 — 처치 뒤 원래 속성과 내용물로 소유 문서가 된다', () => {
  const DAGGER_FLAGS = F_SET(NO_FLAGS, OPERMT)
  const NOTE_FLAGS = F_SET(NO_FLAGS, OPERMT)

  function buildThiefWorld(): TestWorld {
    const thief = rawMonster('도적', {
      gold: 0,
      inventory: [
        rawItem('은장도', {
          flags: DAGGER_FLAGS,
          adjustment: 2,
          pdice: 1,
          value: 40,
          shotscur: 3,
          shotsmax: 5,
          weight: 1,
          keys: ['은장도'],
        }),
        rawItem('주머니', {
          type: CONTAINER,
          flags: F_SET(NO_FLAGS, OCONTN),
          weight: 1,
          contains: [rawItem('쪽지', { weight: 0, value: 1, flags: NOTE_FLAGS })],
        }),
      ],
    })
    return buildWorld({ rooms: [rawRoom({ monsters: [thief] })] })
  }

  it('은장도는 adjustment·pdice·value·shotscur·shotsmax·keys를 유지하고 flags만 줍기 전이를 거친다', async () => {
    const w = buildThiefWorld()
    await w.enter()
    const thief = creatureNamed(w.room, '도적')

    w.kill(thief)

    expect(itemIds(w.room)).toEqual(
      expect.arrayContaining([`${thief.instanceId}:i0`, `${thief.instanceId}:i1`]),
    )
    const events = w.get('은장도', 'g1')
    expect(events.map((e) => e.type)).toEqual(PICKUP_EVENTS)

    const doc = ownedNamed(w, '은장도')
    expect(doc).toMatchObject({
      adjustment: 2,
      pdice: 1,
      value: 40,
      shotscur: 3,
      shotsmax: 5,
      keys: ['은장도'],
      owner: { type: 'character', id: CHAR },
    })
    expect(doc.flags).toBe(pickupTransition(DAGGER_FLAGS))
    expect(doc.flags).not.toBe(DAGGER_FLAGS)
    expect(itemIds(w.room)).not.toContain(`${thief.instanceId}:i0`)
  })

  it('주머니는 쪽지를 내용물로 실은 소유 문서가 되고 내용물 flags는 raw 그대로다', async () => {
    const w = buildThiefWorld()
    await w.enter()
    w.kill(creatureNamed(w.room, '도적'))

    const events = w.get('주머니', 'g2')
    expect(events.map((e) => e.type)).toEqual(PICKUP_EVENTS)

    const doc = ownedNamed(w, '주머니')
    expect(doc.contains).toEqual([expect.objectContaining({ name: '쪽지', value: 1 })])
    expect(doc.contains[0]).not.toHaveProperty('instanceId')
    expect(doc.contains[0]?.flags).toBe(NOTE_FLAGS)
  })
})

// ── 스폰 소지품(굴림 이후 값) ─────────────────────────────────────────────────────────────────

describe('스폰 소지품 — 굴림 이후 값으로 소유 문서가 된다', () => {
  it("perm('fixed'): 마검은 인챈트 결과 adjustment·pdice와 OENCHA를 유지하고 값은 그대로다", async () => {
    const w = buildWorld({
      rooms: [rawRoom({ permMon: [{ interval: 100, ltime: 0, misc: 900 }] })],
      spawnTemplates: [spawnTemplate(900, '수련생', 501)],
      objectTemplates: [
        makeObjectTemplate({
          objnum: 501,
          name: '마검',
          flags: F_SET(NO_FLAGS, ORENCH),
          adjustment: 0,
          pdice: 1,
          value: 200,
          shotscur: 4,
          shotsmax: 9,
          weight: 2,
        }),
      ],
      mrandValues: [1, 0, 99],
    })

    await w.enter()

    // 진입이 perm 리스폰을 일으켜 큐를 모두 소비한다(횟수 → 슬롯 → 인챈트, 값 굴림 없음).
    expect(w.m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [1, 100, 99],
    ])
    expect(w.m.remaining()).toBe(0)

    w.kill(creatureNamed(w.room, '수련생'))
    const dropped = floorFlags(w.room, '마검')
    const events = w.get('마검', 'g1')
    expect(events.map((e) => e.type)).toEqual(PICKUP_EVENTS)

    const doc = ownedNamed(w, '마검')
    expect(doc).toMatchObject({ adjustment: 3, pdice: 4, value: 200, shotscur: 4, shotsmax: 9 })
    expect(F_ISSET(doc.flags, OENCHA)).toBe(true)
    expect(doc.flags).toBe(pickupTransition(dropped))
  })

  it("소환('jitter'): 소환된 부하의 장검은 값 변동 107을 유지하고 인챈트가 없다", async () => {
    const summoner = rawMonster('소환사', { flags: flagsHex(MSUMMO), special: 901, gold: 0 })
    const w = buildWorld({
      rooms: [rawRoom({ monsters: [summoner] })],
      spawnTemplates: [spawnTemplate(901, '부하', 500)],
      objectTemplates: [
        makeObjectTemplate({
          objnum: 500,
          name: '장검',
          value: 100,
          // 0이 아닌 값이라야 속성 복사 누락이 드러난다(ORENCH가 없어 인챈트 굴림은 없다).
          adjustment: 1,
          pdice: 2,
          shotscur: 7,
          shotsmax: 10,
          weight: 2,
          keys: ['장검', '검'],
        }),
      ],
      mrandValues: [1, 0, 107],
    })
    await w.enter()
    expect(w.m.consumed()).toEqual([])

    w.kill(creatureNamed(w.room, '소환사'))

    expect(w.m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [90, 110, 107],
    ])
    expect(w.m.remaining()).toBe(0)

    w.kill(creatureNamed(w.room, '부하'))
    const events = w.get('장검', 'g1')
    expect(events.map((e) => e.type)).toEqual(PICKUP_EVENTS)

    const doc = ownedNamed(w, '장검')
    expect(doc).toMatchObject({ value: 107, adjustment: 1, pdice: 2, shotscur: 7, shotsmax: 10 })
    expect(F_ISSET(doc.flags, OENCHA)).toBe(false)
  })
})

// ── MONEY·퀘스트·MTRADE ───────────────────────────────────────────────────────────────────────

describe('MONEY·퀘스트·MTRADE — 기존 줍기·드롭 규칙을 그대로 따른다', () => {
  it('내장 MONEY는 소유 문서 없이 캐릭터 금화에 더해진다', async () => {
    const holder = rawMonster('전주', {
      inventory: [rawItem('37냥', { type: MONEY, value: 37, keys: ['동전'] })],
    })
    const w = buildWorld({ rooms: [rawRoom({ monsters: [holder] })] })
    await w.enter()
    const dead = creatureNamed(w.room, '전주')
    w.kill(dead)

    const events = w.get('37냥', 'g1')

    expect(events[0]).toMatchObject({ type: 'item:gotGold', amount: 37, gold: START_GOLD + 37 })
    expect(w.inventory()).toHaveLength(0)
    expect(w.bundle.liveRegistry.get(CHAR)?.character.gold).toBe(START_GOLD + 37)
    expect(itemIds(w.room)).not.toContain(`${dead.instanceId}:i0`)
  })

  it('스폰 MONEY는 굴림 뒤에도 소유 문서 없이 금화에 더해진다', async () => {
    const w = buildWorld({
      rooms: [rawRoom({ permMon: [{ interval: 100, ltime: 0, misc: 910 }] })],
      spawnTemplates: [spawnTemplate(910, '환전상', 506)],
      objectTemplates: [
        makeObjectTemplate({ objnum: 506, name: '동전꾸러미', type: MONEY, value: 50, weight: 1 }),
      ],
      mrandValues: [1, 0],
    })
    await w.enter()
    expect(w.m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
    ])
    expect(w.m.remaining()).toBe(0)
    w.kill(creatureNamed(w.room, '환전상'))

    const events = w.get('동전꾸러미', 'g1')

    expect(events[0]).toMatchObject({ type: 'item:gotGold', amount: 50, gold: START_GOLD + 50 })
    expect(w.inventory()).toHaveLength(0)
  })

  it('내장 임무 물건은 주워지고 완료를 기록한다', async () => {
    const keeper = rawMonster('계석치무', {
      inventory: [rawItem('타버린 두루마기', { questnum: 1, weight: 1 })],
    })
    const w = buildWorld({ rooms: [rawRoom({ monsters: [keeper] })] })
    await w.enter()
    const dead = creatureNamed(w.room, '계석치무')
    w.kill(dead)

    const events = w.get('타버린', 'q1')

    expect(events.map((e) => e.type)).toEqual(QUEST_PICKUP_EVENTS)
    expect(itemIds(w.room)).not.toContain(`${dead.instanceId}:i0`)
    expect(ownedNamed(w, '타버린 두루마기').questnum).toBe(1)
    expect(w.bundle.liveRegistry.get(CHAR)?.character.completedQuests).toEqual([1])
  })

  it('스폰 임무 물건도 주워지고 완료를 기록한다', async () => {
    const w = buildWorld({
      rooms: [rawRoom({ permMon: [{ interval: 100, ltime: 0, misc: 920 }] })],
      spawnTemplates: [spawnTemplate(920, '파수꾼', 507)],
      objectTemplates: [
        makeObjectTemplate({ objnum: 507, name: '봉인서', questnum: 2, weight: 1 }),
      ],
      mrandValues: [1, 0],
    })
    await w.enter()
    expect(w.m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
    ])
    expect(w.m.remaining()).toBe(0)
    const dead = creatureNamed(w.room, '파수꾼')
    w.kill(dead)

    const events = w.get('봉인서', 'q1')

    expect(events.map((e) => e.type)).toEqual(QUEST_PICKUP_EVENTS)
    expect(itemIds(w.room)).not.toContain(`${dead.instanceId}:i0`)
    expect(ownedNamed(w, '봉인서').questnum).toBe(2)
    expect(w.bundle.liveRegistry.get(CHAR)?.character.completedQuests).toEqual([2])
  })

  it('MTRADE 몬스터는 소지품을 떨어뜨리지 않고 금화만 떨어뜨린다', async () => {
    const trader = rawMonster('상인', {
      flags: F_SET(NO_FLAGS, MTRADE),
      gold: 10,
      inventory: [rawItem('상품', { value: 5 })],
    })
    const w = buildWorld({ rooms: [rawRoom({ monsters: [trader] })] })
    await w.enter()
    const dead = creatureNamed(w.room, '상인')
    expect(dead.inventory).toHaveLength(1)

    w.kill(dead)

    const ids = itemIds(w.room)
    expect(ids.filter((id) => id.startsWith(`${dead.instanceId}:i`))).toHaveLength(0)
    expect(ids.filter((id) => id === `${dead.instanceId}:gold`)).toHaveLength(1)
  })
})
