import { vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { makeExitTo, makeRoom as makeRoomBase } from '../world/roomFixtures.testutil.js'
import { type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — 라이브 월드 의존 묶음을 진입 코어·이동·수명 어댑터·방 리졸버로 파생하는 순수 팩토리
 * (Story 7). 팩토리는 transport 없이 단위 테스트 가능해야 하며(#5), transport 결합은 assembleRoomChannelPort
 * 하나에 격리한다. 채팅 전파는 wiring 레벨(2세션 하네스 아님)로 검증한다(#6).
 */
export function makeCharacter(id: string, currentRoom: number): Character {
  return {
    _id: id,
    name: '테스토스',
    class: 4,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom,
    hpCurrent: 42,
    mpCurrent: 15,
    level: 7,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: 'acct-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

export function makeRoom(
  roomId: number,
  occupantIds: readonly string[] = [],
  exits: readonly { name: string; targetRoomId: number }[] = [],
  overrides: Partial<RoomNode> = {},
): RoomNode {
  return makeRoomBase({
    roomId,
    name: `방-${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits: exits.map(({ name, targetRoomId }) => makeExitTo(name, targetRoomId)),
    occupants: new Set<string>(occupantIds),
    ...overrides,
  })
}

/** 하네스가 고정으로 쓰는 현재 절대 틱 — P-flag 합성 시점 seam의 값이다. */
export const NOW_TICK = 7

export type BundleHarness = {
  bundle: LiveWorldWiringBundle
  worldGraph: Map<number, RoomNode>
  liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
  markDirty: ReturnType<typeof vi.fn>
  markDirtyRelocating: ReturnType<typeof vi.fn>
  onRoomEntered: ReturnType<typeof vi.fn>
  onRoomLeft: ReturnType<typeof vi.fn>
  warn: ReturnType<typeof vi.fn>
  error: ReturnType<typeof vi.fn>
  findById: ReturnType<typeof vi.fn>
  peekPending: ReturnType<typeof vi.fn>
  peekPendingObjects: ReturnType<typeof vi.fn>
  now: ReturnType<typeof vi.fn>
}

export function makeBundle(
  worldGraph: Map<number, RoomNode>,
  character?: Character,
): BundleHarness {
  const liveRegistry = createLiveCharacterRegistry()
  const markDirty = vi.fn()
  const markDirtyRelocating = vi.fn()
  const onRoomEntered = vi.fn()
  const onRoomLeft = vi.fn()
  const warn = vi.fn()
  const error = vi.fn()
  const findById = vi.fn((_id: string) => Promise.resolve(character ?? null))
  const peekPending = vi.fn((_collection: string, _id: string): unknown => undefined)
  const peekPendingObjects = vi.fn((): ReadonlyArray<unknown> => [])
  const hydrateInventory = vi.fn((_id: string) => Promise.resolve([]))
  const now = vi.fn(() => NOW_TICK)

  const bundle: LiveWorldWiringBundle = {
    worldGraph,
    liveRegistry,
    characterRepo: { findById, hydrateInventory },
    // 사망 seam 원재료 — 이 하네스는 소환·리스폰 경로를 검증하지 않아 빈 인덱스와 신규 발급기를 싣는다.
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty,
    markDirtyRelocating,
    peekPending,
    peekPendingObjects,
    currentHour: () => 12,
    now,
    onRoomEntered,
    onRoomLeft,
    logger: { warn, error },
  }
  return {
    bundle,
    worldGraph,
    liveRegistry,
    markDirty,
    markDirtyRelocating,
    onRoomEntered,
    onRoomLeft,
    warn,
    error,
    findById,
    peekPending,
    peekPendingObjects,
    now,
  }
}
