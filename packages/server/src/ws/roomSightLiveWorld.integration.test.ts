import { afterEach, describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`combatRoomBroadcast.integration.test.ts`와 같은 문서화된 예외). 나머지 dice export는 실제 구현 그대로다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  serverEventSchema,
  type Character,
  type ClientCommand,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { loadWorldGraph } from '../world/worldGraph.js'
import { buildSpawnTemplateIndex } from '../world/spawn.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { hasFlag } from '../world/door.js'
import { F_SET, OLIGHT } from '../world/hexFlags.js'
import { RDARKN, RDARKR } from '../world/roomFlags.js'
import { clearBlind, grantBlind } from '../combat/statusEffects.js'
import { ELF, HUMAN } from '../items/flags.js'
import { HELD, LIGHTSOURCE } from '../items/taxonomy.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { COUNTER_HIT, monster } from './creatureTickLiveWorld.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 방 시야 게이트 실제 월드 통합 테스트(스펙 §3.8 server 통합, G4) — 실제 `data/world` 그래프를
 * `loadWorldGraph()`로 읽고, `infoLiveWorld.integration.test.ts`의 조립 순서(`createWorldRuntime` →
 * `createLiveWorldWiring` → `buildGameCommandDeps` → 라우터 레지스트리·`dispatch`)를 소켓 없이 관통한다.
 *
 * 게임 시각은 묶음의 `currentHour`를 테스트가 바꾸는 클로저로 둔다(기본 0 — 부팅 직후 밤). 다른 하네스는
 * 12시로 고정돼 있어 RDARKN 밤 분기를 볼 수 없다.
 */

/** 밤에만 어두운 방(RDARKN) — 훈련장 미로. */
const NIGHT_DARK_ROOM = 226
/** 늘 어두운 방(RDARKR) — 우물 밑. */
const ALWAYS_DARK_ROOM = 149
/** 어둠 비트가 없는 밝은 방 — 실명·방 변화 통지 시나리오용. */
const BRIGHT_ROOM = 225
const NOW = 500
/** 실명 만료 — 테스트 시각(NOW)보다 한참 뒤. */
const FAR_FUTURE = 1_000_000_000

const HUMAN_ID = 'char-human'
const ELF_ID = 'char-elf'
const OTHER_ID = 'char-other'
const BLIND_ID = 'char-blind'

const TORCH_ID = '650000000000000000000d31'
const OTHER_TORCH_ID = '650000000000000000000d32'

// ── 픽스처 ───────────────────────────────────────────────────────────────────────────────────

/** 연료가 남은 횃불(LIGHTSOURCE·OLIGHT·shotscur 5). `equipped`면 HELD 칸(slot 16)에 둔다. */
function torch(id: string, ownerId: string, equipped: boolean): ObjectInstance {
  return makeObjectInstance({
    _id: id,
    owner: { type: 'character', id: ownerId },
    name: '횃불',
    keys: ['횃불'],
    type: LIGHTSOURCE,
    wearflag: HELD,
    flags: F_SET(NO_FLAGS, OLIGHT),
    shotsmax: 5,
    shotscur: 5,
    equipped,
    slot: equipped ? HELD - 1 : null,
  })
}

/** 직업 FIGHTER(4, CARETAKER 미만) 캐릭터. 종족은 호출자가 명시한다(공유 시드 기본은 DWARF라 어둠 예외다). */
function seed(id: string, name: string, room: number, overrides: Partial<Character>): Character {
  return makeCharacter({
    _id: id,
    name,
    currentRoom: room,
    accountId: `acct-${id}`,
    class: 4,
    ...overrides,
  })
}

// ── 조립 ─────────────────────────────────────────────────────────────────────────────────────

interface WorldOptions {
  readonly seeds: readonly Character[]
  readonly inventories?: Readonly<Record<string, readonly ObjectInstance[]>>
}

interface World {
  readonly graph: Map<number, RoomNode>
  readonly liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
  /** 게임 시각을 바꾼다(묶음 `currentHour` 클로저). */
  setHour(hour: number): void
  /** hydrate → place로 세션 진입을 재현한다. */
  enter(characterId: string): Promise<void>
  /** 그 캐릭터로 명령을 디스패치하고 반환 이벤트를 돌려준다. */
  run(characterId: string, command: ClientCommand): readonly ServerEvent[]
  /** 한 캐릭터가 전송으로 받은 이벤트(전송 순서). */
  sentTo(characterId: string): ServerEvent[]
  clearSent(): void
}

let sentEvents: Array<readonly [string, ServerEvent]> = []

afterEach(() => {
  // 모든 전송 이벤트는 와이어 스키마를 통과해야 한다(클라이언트가 같은 스키마로 읽는다).
  for (const [, event] of sentEvents) serverEventSchema.parse(event)
  sentEvents = []
  combatRngScript.reset()
  vi.clearAllMocks()
})

function buildWorld(options: WorldOptions): World {
  const graph = loadWorldGraph()
  let hour = 0
  const now = (): number => NOW
  const worldRuntime = createWorldRuntime(graph, {
    now,
    templates: buildSpawnTemplateIndex([]),
    events: [],
  })
  const seeds = new Map(options.seeds.map((c) => [c._id, c]))
  const liveRegistry = createLiveCharacterRegistry()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: graph,
    liveRegistry,
    characterRepo: {
      findById: (id) => Promise.resolve(seeds.get(id) ?? null),
      hydrateInventory: (id) => Promise.resolve([...(options.inventories?.[id] ?? [])]),
    },
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    objectTemplates: makeTemplateIndex([]),
    markDirty: vi.fn<LiveWorldWiringBundle['markDirty']>(),
    markDirtyRelocating: vi.fn<LiveWorldWiringBundle['markDirtyRelocating']>(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => hour,
    now,
    onRoomEntered: worldRuntime.onRoomEntered,
    onRoomLeft: worldRuntime.onRoomLeft,
    logger: { warn: vi.fn(), error: vi.fn() },
  }
  const sendToCharacter = (characterId: string, event: ServerEvent): void => {
    sentEvents.push([characterId, event])
  }
  const wiring = createLiveWorldWiring(bundle, { sendToCharacter })
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding),
  )

  return {
    graph,
    liveRegistry,
    setHour(next) {
      hour = next
    },
    async enter(characterId) {
      wiring.liveWorldBinding.entry.place(await wiring.liveWorldBinding.entry.hydrate(characterId))
    },
    run(characterId, command) {
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${characterId}`, characterId },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome, JSON.stringify(result.events)).toBe('handled')
      for (const event of result.events) serverEventSchema.parse(event)
      return result.events
    },
    sentTo: (characterId) =>
      sentEvents.filter(([id]) => id === characterId).map(([, event]) => event),
    clearSent() {
      sentEvents = []
    },
  }
}

// ── 단언 헬퍼 ────────────────────────────────────────────────────────────────────────────────

type RoomEvent = Extract<ServerEvent, { type: 'world:room' }>
type LookRoomView = Extract<
  ServerEvent,
  { type: 'info:result'; action: 'look'; kind: 'room' }
>['view']

function onlyRoomEvent(events: readonly ServerEvent[]): RoomEvent {
  const rooms = events.filter((e): e is RoomEvent => e.type === 'world:room')
  expect(rooms).toHaveLength(1)
  const [room] = rooms
  if (room === undefined) throw new Error('world:room 없음')
  return room
}

function lookView(events: readonly ServerEvent[]): LookRoomView {
  expect(events).toHaveLength(1)
  const [event] = events
  if (event?.type !== 'info:result' || event.action !== 'look' || event.kind !== 'room') {
    throw new Error(`봐 방 결과가 아니다: ${JSON.stringify(event)}`)
  }
  return event.view
}

const LOOK: ClientCommand = { type: 'info:query', action: 'look', target: '', id: 'look' }

/** 실제 그래프에서 `target` 방으로 이어진 출구를 가진 이웃 방과 그 출구 이름을 찾는다(출구 flags 0만). */
function entranceTo(graph: Map<number, RoomNode>, target: number): { from: number; exit: string } {
  for (const room of graph.values()) {
    const exit = room.exits.find((e) => e.targetRoomId === target && e.flags.every((b) => b === 0))
    if (exit !== undefined) return { from: room.roomId, exit: exit.name }
  }
  throw new Error(`${target}번 방으로 이어진 출구가 없다`)
}

function roomOf(graph: Map<number, RoomNode>, roomId: number): RoomNode {
  const room = graph.get(roomId)
  if (room === undefined) throw new Error(`${roomId}번 방 없음`)
  return room
}

// ── T7.1 데이터 전제 ─────────────────────────────────────────────────────────────────────────

describe('방 시야 실제 월드 — 데이터 전제', () => {
  it('방 226은 RDARKN이고 RDARKR가 아니며, 방 149는 RDARKR다', () => {
    const graph = loadWorldGraph()
    const nightDark = roomOf(graph, NIGHT_DARK_ROOM)
    const alwaysDark = roomOf(graph, ALWAYS_DARK_ROOM)
    const bright = roomOf(graph, BRIGHT_ROOM)

    expect(hasFlag(nightDark.flags, RDARKN)).toBe(true)
    expect(hasFlag(nightDark.flags, RDARKR)).toBe(false)
    expect(hasFlag(alwaysDark.flags, RDARKR)).toBe(true)
    expect(hasFlag(bright.flags, RDARKR)).toBe(false)
    expect(hasFlag(bright.flags, RDARKN)).toBe(false)
  })
})

// ── T7.2 어두운 방 진입·횃불·엘프 예외 ───────────────────────────────────────────────────────

describe('방 시야 실제 월드 — 밤의 RDARKN 방', () => {
  it('0시에 빛 없는 인간이 226으로 들어가면 world:room이 dark로 가려진다', async () => {
    const graph = loadWorldGraph()
    const { from, exit } = entranceTo(graph, NIGHT_DARK_ROOM)
    const w = buildWorld({ seeds: [seed(HUMAN_ID, '인간', from, { race: HUMAN })] })
    await w.enter(HUMAN_ID)

    const view = onlyRoomEvent(w.run(HUMAN_ID, { type: 'world:move', direction: exit }))

    expect(view.roomId).toBe(NIGHT_DARK_ROOM)
    expect(view.obscured).toBe('dark')
    expect(view.exits).toEqual([])
  })

  it('횃불을 쥐고 인자 없이 보면 가려지지 않는다', async () => {
    const graph = loadWorldGraph()
    const { from, exit } = entranceTo(graph, NIGHT_DARK_ROOM)
    const w = buildWorld({
      seeds: [seed(HUMAN_ID, '인간', from, { race: HUMAN })],
      inventories: { [HUMAN_ID]: [torch(TORCH_ID, HUMAN_ID, false)] },
    })
    await w.enter(HUMAN_ID)
    expect(onlyRoomEvent(w.run(HUMAN_ID, { type: 'world:move', direction: exit })).obscured).toBe(
      'dark',
    )

    const held = w.run(HUMAN_ID, { type: 'item:hold', target: '횃불', id: 'h1' })
    expect(held.map((e) => e.type)).toContain('item:equipped')
    const view = lookView(w.run(HUMAN_ID, LOOK))

    expect(view.roomId).toBe(NIGHT_DARK_ROOM)
    expect(view.obscured).toBeUndefined()
    expect(view.exits.length).toBeGreaterThan(0)
  })

  it('엘프는 같은 이동에서 가려지지 않는다', async () => {
    const graph = loadWorldGraph()
    const { from, exit } = entranceTo(graph, NIGHT_DARK_ROOM)
    const w = buildWorld({ seeds: [seed(ELF_ID, '엘프', from, { race: ELF })] })
    await w.enter(ELF_ID)

    const view = onlyRoomEvent(w.run(ELF_ID, { type: 'world:move', direction: exit }))

    expect(view.roomId).toBe(NIGHT_DARK_ROOM)
    expect(view.obscured).toBeUndefined()
    expect(view.exits.length).toBeGreaterThan(0)
  })

  it('12시에는 빛 없는 인간도 가려지지 않는다(RDARKN은 밤 한정)', async () => {
    const graph = loadWorldGraph()
    const { from, exit } = entranceTo(graph, NIGHT_DARK_ROOM)
    const w = buildWorld({ seeds: [seed(HUMAN_ID, '인간', from, { race: HUMAN })] })
    w.setHour(12)
    await w.enter(HUMAN_ID)

    const view = onlyRoomEvent(w.run(HUMAN_ID, { type: 'world:move', direction: exit }))

    expect(view.roomId).toBe(NIGHT_DARK_ROOM)
    expect(view.obscured).toBeUndefined()
  })
})

// ── T7.3 RDARKR 방의 다른 점유자 빛 ──────────────────────────────────────────────────────────

describe('방 시야 실제 월드 — RDARKR 방의 다른 사람 빛', () => {
  it('149에 횃불을 쥔 다른 캐릭터가 있으면 빛 없는 인간이 들어가도 가려지지 않는다', async () => {
    const graph = loadWorldGraph()
    const { from, exit } = entranceTo(graph, ALWAYS_DARK_ROOM)
    const w = buildWorld({
      seeds: [
        seed(OTHER_ID, '횃불지기', ALWAYS_DARK_ROOM, { race: HUMAN }),
        seed(HUMAN_ID, '인간', from, { race: HUMAN }),
      ],
      inventories: { [OTHER_ID]: [torch(OTHER_TORCH_ID, OTHER_ID, true)] },
    })
    w.setHour(12) // RDARKR는 시각과 무관하게 어둡다
    await w.enter(OTHER_ID)
    await w.enter(HUMAN_ID)

    const view = onlyRoomEvent(w.run(HUMAN_ID, { type: 'world:move', direction: exit }))

    expect(view.roomId).toBe(ALWAYS_DARK_ROOM)
    expect(view.obscured).toBeUndefined()
    expect(view.occupants.map((o) => o.characterId)).toContain(OTHER_ID)
  })

  it('다른 캐릭터가 없으면 같은 진입이 dark로 가려진다(대조)', async () => {
    const graph = loadWorldGraph()
    const { from, exit } = entranceTo(graph, ALWAYS_DARK_ROOM)
    const w = buildWorld({ seeds: [seed(HUMAN_ID, '인간', from, { race: HUMAN })] })
    w.setHour(12)
    await w.enter(HUMAN_ID)

    const view = onlyRoomEvent(w.run(HUMAN_ID, { type: 'world:move', direction: exit }))

    expect(view.roomId).toBe(ALWAYS_DARK_ROOM)
    expect(view.obscured).toBe('dark')
  })
})

// ── T7.4 실명 봐와 해제 ──────────────────────────────────────────────────────────────────────

describe('방 시야 실제 월드 — 실명', () => {
  it('실명이면 밝은 방에서 인자 없는 봐가 blind로 가려지고, 실명을 풀면 다시 보인다', async () => {
    const blinded = grantBlind(seed(BLIND_ID, '장님', BRIGHT_ROOM, { race: HUMAN }), FAR_FUTURE)
    const w = buildWorld({ seeds: [blinded] })
    w.setHour(12)
    await w.enter(BLIND_ID)

    const obscured = lookView(w.run(BLIND_ID, LOOK))
    expect(obscured.roomId).toBe(BRIGHT_ROOM)
    expect(obscured.obscured).toBe('blind')
    expect(obscured.exits).toEqual([])

    // 레지스트리 문서 교체(writer 관례)로 실명을 푼다.
    const live = w.liveRegistry.get(BLIND_ID)
    if (live === undefined) throw new Error('라이브 엔트리 없음')
    w.liveRegistry.register({ ...live, character: clearBlind(live.character) })

    const cleared = lookView(w.run(BLIND_ID, LOOK))
    expect(cleared.roomId).toBe(BRIGHT_ROOM)
    expect(cleared.obscured).toBeUndefined()
    expect(cleared.exits.length).toBeGreaterThan(0)
  })
})

// ── T7.5 실명 관찰자가 있는 방의 방 변화 통지 ────────────────────────────────────────────────

describe('방 시야 실제 월드 — 몬스터 사망 방 변화 통지', () => {
  it('몬스터가 죽어 방 뷰가 나가면 실명 관찰자만 blind, 일반 관찰자는 몬스터가 빠진 뷰를 받는다', async () => {
    const attackerId = 'char-attacker'
    const w = buildWorld({
      seeds: [
        seed(attackerId, '공격자', BRIGHT_ROOM, { race: HUMAN }),
        grantBlind(seed(BLIND_ID, '장님', BRIGHT_ROOM, { race: HUMAN }), FAR_FUTURE),
        seed(OTHER_ID, '구경꾼', BRIGHT_ROOM, { race: HUMAN }),
      ],
    })
    w.setHour(12)
    const goblin = monster(`${BRIGHT_ROOM}:sight-goblin`, '고블린', { hpcur: 1 })
    roomOf(w.graph, BRIGHT_ROOM).creatures.push(goblin)
    await w.enter(attackerId)
    await w.enter(BLIND_ID)
    await w.enter(OTHER_ID)
    w.clearSent()

    // 굴림 예산 3: 오프너 명중·피해·크리(hp 1이라 처치).
    combatRngScript.load([...COUNTER_HIT])
    w.run(attackerId, { type: 'combat:attack', target: '고블린', id: 'a1' })
    expect(combatRngScript.remaining()).toBe(0)
    expect(roomOf(w.graph, BRIGHT_ROOM).creatures.map((c) => c.instanceId)).not.toContain(
      goblin.instanceId,
    )

    const blindView = onlyRoomEvent(w.sentTo(BLIND_ID))
    expect(blindView.roomId).toBe(BRIGHT_ROOM)
    expect(blindView.obscured).toBe('blind')
    expect(blindView.creatures).toEqual([])
    expect(blindView.occupants).toEqual([])

    const normalView = onlyRoomEvent(w.sentTo(OTHER_ID))
    expect(normalView.roomId).toBe(BRIGHT_ROOM)
    expect(normalView.obscured).toBeUndefined()
    expect(normalView.creatures.map((c) => c.instanceId)).not.toContain(goblin.instanceId)
    expect(normalView.occupants.map((o) => o.characterId)).toEqual(
      expect.arrayContaining([attackerId, BLIND_ID, OTHER_ID]),
    )
  })
})
