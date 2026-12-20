import { vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeRoom as makeRoomBase } from '../world/roomFixtures.testutil.js'
import { makeCharacter as makeCharacterFixture } from '../world/characterFixtures.testutil.js'
import type { SpawnTemplate } from '../world/spawn.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import type { LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * 전투 연결 테스트 공용 하네스 — `combatWiring.test.ts`(세션 수명·attackDeps·조립)와
 * `combatWiring.combatTick.test.ts`(몬스터 전투 tick 조립)가 공유한다.
 */

/** 하네스가 고정으로 쓰는 현재 절대 틱 — P-flag 합성 시점 seam의 값이다. */
export const NOW_TICK = 7

/** 시드 캐릭터 — 공유 픽스처에 id·방만 얹는다(리터럴을 다시 적으면 schemaVersion이 또 갈린다). */
export function makeCharacter(
  id: string,
  currentRoom: number,
  overrides: Partial<Character> = {},
): Character {
  return makeCharacterFixture({ _id: id, currentRoom, ...overrides })
}

export function makeRoom(roomId: number, overrides: Partial<RoomNode> = {}): RoomNode {
  return makeRoomBase({ roomId, ...overrides })
}

export type Harness = {
  bundle: LiveWorldWiringBundle
  worldGraph: Map<number, RoomNode>
  liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
  markDirty: ReturnType<typeof vi.fn>
  onRoomLeft: ReturnType<typeof vi.fn>
  spawnTemplates: Map<number, SpawnTemplate>
}

export function makeBundle(
  worldGraph: Map<number, RoomNode>,
  character: Character,
  overrides: Partial<LiveWorldWiringBundle> = {},
): Harness {
  const liveRegistry = createLiveCharacterRegistry()
  const markDirty = vi.fn()
  const onRoomLeft = vi.fn()
  const spawnTemplates = new Map<number, SpawnTemplate>()

  const bundle: LiveWorldWiringBundle = {
    worldGraph,
    liveRegistry,
    characterRepo: {
      findById: vi.fn(() => Promise.resolve(character)),
      hydrateInventory: vi.fn(() => Promise.resolve([])),
    },
    spawnTemplates,
    alloc: createInstanceIdAllocator(worldGraph.values()),
    markDirty,
    markDirtyRelocating: vi.fn(),
    peekPending: vi.fn((): unknown => undefined),
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now: () => NOW_TICK,
    onRoomEntered: vi.fn(),
    onRoomLeft,
    logger: { warn: vi.fn(), error: vi.fn() },
    ...overrides,
  }
  return {
    bundle,
    worldGraph,
    liveRegistry,
    markDirty,
    onRoomLeft,
    spawnTemplates,
  }
}
