import { expect, vi } from 'vitest'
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
import { CHARACTERS_COLLECTION } from '../world/markCharacterDirty.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 이동 명령(귀환·경계 등) 라이브 월드 통합 테스트의 공용 조립 — 실제 `data/world` 그래프를 `loadWorldGraph()`로 읽고
 * `createWorldRuntime` → `createLiveWorldWiring` → plugin과 같은 `buildGameCommandDeps` → 라우터 레지스트리·
 * `dispatch`를 소켓 없이 관통한다(`roomSightLiveWorld.integration.test.ts` 조립 선례, `doorLiveWorld` 관통 선례).
 *
 * 저장 대기열은 묶음 `markDirty`가 받은 마지막 characters 스냅샷을 `peekPending`이 돌려주는 메모리 표로 흉내 낸다
 * (SaveEngine의 미영속 overlay 계약). 재접속은 `entry.release` → `hydrate` → `place`로 재현한다.
 *
 * 굴림 결정성(`defaultCombatRng` 모킹)은 `vi.mock` 호이스팅이 테스트 파일에서만 동작하므로 각 테스트 파일이 맡는다.
 * 파일명이 `.testutil.ts`라 server build·coverage glob에서 제외된다.
 */

export interface LiveWorld {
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

export interface LiveWorldOptions {
  /** 묶음 시계 seam — 기본은 고정 시각 500. */
  readonly now?: () => number
}

let sentEvents: Array<readonly [string, ServerEvent]> = []

/** 지금까지 push된 이벤트를 스키마로 검증하고 비운다 — 테스트 파일의 `afterEach`가 부른다. */
export function drainSentEvents(): void {
  for (const [, event] of sentEvents) serverEventSchema.parse(event)
  sentEvents = []
}

/** 시드 캐릭터를 저장소에 둔 실데이터 라이브 월드를 조립한다(입장은 `enter`로 따로 한다). */
export function buildLiveWorld(
  seeds: readonly Character[],
  options: LiveWorldOptions = {},
): LiveWorld {
  const graph = loadWorldGraph()
  const now = options.now ?? ((): number => 500)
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

/** 그래프에서 방을 꺼낸다 — 없으면 데이터 전제가 깨진 것이라 throw한다. */
export function roomOf(graph: Map<number, RoomNode>, roomId: number): RoomNode {
  const room = graph.get(roomId)
  if (room === undefined) throw new Error(`${roomId}번 방 없음`)
  return room
}
