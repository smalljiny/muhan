import { afterEach, describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`roomSightLiveWorld.integration.test.ts`와 같은 문서화된 예외). 귀환 시나리오는 굴림을 소비하지 않는다 —
// 소비되면 스크립트가 throw한다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import {
  serverEventSchema,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { loadWorldGraph } from '../world/worldGraph.js'
import { buildSpawnTemplateIndex } from '../world/spawn.js'
import { createWorldRuntime } from '../world/worldRuntime.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeCreature } from '../world/roomFixtures.testutil.js'
import { CHARACTERS_COLLECTION } from '../world/markCharacterDirty.js'
import { RECALL_MESSAGES, RECALL_ROOM_ID } from '../world/recall.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 귀환 라이브 월드 통합 테스트(스펙 §3.10 server 통합) — 실제 `data/world` 그래프를 `loadWorldGraph()`로 읽고
 * `createWorldRuntime` → `createLiveWorldWiring` → plugin과 같은 `buildGameCommandDeps` → 라우터 레지스트리·
 * `dispatch`를 소켓 없이 관통한다(`roomSightLiveWorld.integration.test.ts` 조립 선례, `doorLiveWorld` 관통 선례).
 *
 * 저장 대기열은 묶음 `markDirty`가 받은 마지막 characters 스냅샷을 `peekPending`이 돌려주는 메모리 표로 흉내 낸다
 * (SaveEngine의 미영속 overlay 계약). 재접속은 `entry.release` → `hydrate` → `place`로 재현한다.
 */

/** 광장 동쪽 방 — 1001과 출구로 이어진 평범한 방. */
const EAST_ROOM = 1002
const NOW = 500

const A = 'char-recall-a'
const B = 'char-recall-b'
const C = 'char-recall-c'

/** FIGHTER(4) 캐릭터 — 레벨 7 기본, 박탈 시나리오만 21로 올린다. */
function seed(
  id: string,
  name: string,
  room: number,
  overrides: Partial<Character> = {},
): Character {
  return makeCharacter({
    _id: id,
    name,
    currentRoom: room,
    accountId: `acct-${id}`,
    class: 4,
    mpCurrent: 30,
    ...overrides,
  })
}

interface World {
  readonly graph: Map<number, RoomNode>
  readonly liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
  readonly wiring: ReturnType<typeof createLiveWorldWiring>
  /** characters 저장 대기열의 마지막 스냅샷. */
  pending(characterId: string): Record<string, unknown> | undefined
  enter(characterId: string): Promise<void>
  release(characterId: string): void
  run(characterId: string, command: ClientCommand): readonly ServerEvent[]
  sentTo(characterId: string): ServerEvent[]
  clearSent(): void
}

let sentEvents: Array<readonly [string, ServerEvent]> = []

afterEach(() => {
  for (const [, event] of sentEvents) serverEventSchema.parse(event)
  sentEvents = []
  combatRngScript.reset()
  vi.clearAllMocks()
})

function buildWorld(seeds: readonly Character[]): World {
  const graph = loadWorldGraph()
  const now = (): number => NOW
  const worldRuntime = createWorldRuntime(graph, {
    now,
    templates: buildSpawnTemplateIndex([]),
    events: [],
  })
  const stored = new Map(seeds.map((c) => [c._id, c]))
  const pendingCharacters = new Map<string, Record<string, unknown>>()
  const liveRegistry = createLiveCharacterRegistry()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: graph,
    liveRegistry,
    characterRepo: {
      findById: (id) => Promise.resolve(stored.get(id) ?? null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: worldRuntime.templates,
    alloc: worldRuntime.alloc,
    objectTemplates: makeTemplateIndex([]),
    markDirty: vi.fn<LiveWorldWiringBundle['markDirty']>((collection, id, snapshot) => {
      if (collection === CHARACTERS_COLLECTION) {
        pendingCharacters.set(id, snapshot as Record<string, unknown>)
      }
    }),
    markDirtyRelocating: vi.fn<LiveWorldWiringBundle['markDirtyRelocating']>(),
    peekPending: (collection, id) =>
      collection === CHARACTERS_COLLECTION ? pendingCharacters.get(id) : undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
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
    wiring,
    pending: (id) => pendingCharacters.get(id),
    async enter(characterId) {
      wiring.liveWorldBinding.entry.place(await wiring.liveWorldBinding.entry.hydrate(characterId))
    },
    release(characterId) {
      wiring.liveWorldBinding.entry.release(characterId)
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

function roomOf(graph: Map<number, RoomNode>, roomId: number): RoomNode {
  const room = graph.get(roomId)
  if (room === undefined) throw new Error(`${roomId}번 방 없음`)
  return room
}

/** 수신 이벤트를 `종류[:단계]` 표지로 줄인다 — 귀환 관련 이벤트만 남긴다. */
function recallTimeline(events: readonly ServerEvent[], subjectId: string): string[] {
  return events.flatMap((e) => {
    if (e.type === 'world:recallObserved' && e.actor.characterId === subjectId) {
      return [`recallObserved:${e.phase}`]
    }
    if (e.type === 'world:presence' && e.subject.characterId === subjectId) {
      return [`presence:${e.change.change}`]
    }
    return []
  })
}

const RECALL: ClientCommand = { type: 'world:recall', id: 'rc' }

describe('귀환 실제 월드 — 데이터 전제', () => {
  it('1001(광장)과 1002가 그래프에 있고 1002는 1001이 아니다', () => {
    const graph = loadWorldGraph()
    expect(roomOf(graph, RECALL_ROOM_ID).name).toBe('광장')
    expect(roomOf(graph, EAST_ROOM).roomId).not.toBe(RECALL_ROOM_ID)
  })
})

describe('귀환 실제 월드 — 재배치와 관찰자', () => {
  it('다른 방에서 귀환하면 출발 방 B와 1001의 C가 통지를 받고 A는 1001로 옮겨 저장된다', async () => {
    const w = buildWorld([
      seed(A, '귀환자', EAST_ROOM),
      seed(B, '구경꾼', EAST_ROOM),
      seed(C, '광장지기', RECALL_ROOM_ID),
    ])
    await w.enter(A)
    await w.enter(B)
    await w.enter(C)
    w.clearSent()

    const events = w.run(A, RECALL)

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'world:room'])
    expect(events[0]).toEqual({ type: 'world:recalled', mpDrained: false })
    const room = events[1]
    expect(room?.type === 'world:room' && room.roomId).toBe(RECALL_ROOM_ID)

    expect(recallTimeline(w.sentTo(B), A)).toEqual(['recallObserved:vanished', 'presence:exited'])
    expect(recallTimeline(w.sentTo(C), A)).toEqual(['presence:entered', 'recallObserved:appeared'])
    expect(recallTimeline(w.sentTo(A), A)).toEqual([])

    expect(roomOf(w.graph, EAST_ROOM).occupants.has(A)).toBe(false)
    expect(roomOf(w.graph, RECALL_ROOM_ID).occupants.has(A)).toBe(true)
    expect(w.liveRegistry.get(A)?.character.currentRoom).toBe(RECALL_ROOM_ID)
    expect(w.pending(A)?.currentRoom).toBe(RECALL_ROOM_ID)

    // 다음 world:room도 광장이다(인자 없는 봐).
    const look = w.run(A, { type: 'info:query', action: 'look', target: '', id: 'look' })
    expect(look).toEqual([
      expect.objectContaining({
        type: 'info:result',
        action: 'look',
        view: expect.objectContaining({ roomId: RECALL_ROOM_ID }) as unknown,
      }),
    ])
  })
})

describe('귀환 실제 월드 — 도력 박탈', () => {
  it('레벨 21 캐릭터는 character:stats.mpCurrent가 0이고 재접속 hydrate 뒤에도 0이다', async () => {
    const w = buildWorld([seed(A, '고수', EAST_ROOM, { level: 21 })])
    await w.enter(A)

    const events = w.run(A, RECALL)

    expect(events.map((e) => e.type)).toEqual(['world:recalled', 'character:stats', 'world:room'])
    expect(events[0]).toEqual({ type: 'world:recalled', mpDrained: true })
    expect(events[1]).toMatchObject({ type: 'character:stats', mpCurrent: 0 })
    expect(w.wiring.attackDeps.combatRegistry.get(A)?.mpCurrent).toBe(0)
    expect(w.pending(A)).toMatchObject({ mpCurrent: 0, currentRoom: RECALL_ROOM_ID })

    w.release(A)
    expect(w.liveRegistry.get(A)).toBeUndefined()
    await w.enter(A)

    const rehydrated = w.liveRegistry.get(A)?.character
    expect(rehydrated?.mpCurrent).toBe(0)
    expect(rehydrated?.currentRoom).toBe(RECALL_ROOM_ID)
    expect(w.wiring.attackDeps.combatRegistry.get(A)?.mpCurrent).toBe(0)
  })
})

describe('귀환 실제 월드 — 전투 중 거부', () => {
  it('몬스터와 전투 중이면 rule_rejected 원문으로 거부하고 방이 그대로다', async () => {
    const w = buildWorld([seed(A, '싸움꾼', EAST_ROOM)])
    roomOf(w.graph, EAST_ROOM).creatures.push(
      makeCreature(`${EAST_ROOM}:recall-goblin`, '고블린', { enemies: [A] }),
    )
    await w.enter(A)
    w.clearSent()

    expect(w.run(A, RECALL)).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: RECALL_MESSAGES.fighting,
        correlationId: 'rc',
      },
    ])
    expect(RECALL_MESSAGES.fighting).toBe('당신은 싸우고 있는 중입니다!!')
    expect(w.liveRegistry.get(A)?.character.currentRoom).toBe(EAST_ROOM)
    expect(roomOf(w.graph, EAST_ROOM).occupants.has(A)).toBe(true)
    expect(roomOf(w.graph, RECALL_ROOM_ID).occupants.has(A)).toBe(false)
  })
})
