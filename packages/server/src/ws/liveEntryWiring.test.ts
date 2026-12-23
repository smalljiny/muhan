import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { RoomNode } from 'shared'
import { shiftCharacterTimers } from '../character/timerShift.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import * as entryModule from '../world/liveCharacterEntry.js'
import type { LiveCharacterEntryDeps } from '../world/liveCharacterEntry.js'
import { assembleLiveEntry, type LiveEntryBundle, type LiveEntryParts } from './liveEntryWiring.js'

/**
 * liveEntryWiring — 진입 코어 조립. 원시 `(collection, id)` seam을 'characters'로 **1회** 좁혀 진입 코어에
 * 넘기고, presence 방송기는 호출자(liveWorldWiring)가 만든 참조를 그대로 넘긴다(단일 인스턴스 규칙 #3).
 */
vi.mock('../world/liveCharacterEntry.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../world/liveCharacterEntry.js')>()
  return { ...actual, createLiveCharacterEntry: vi.fn(actual.createLiveCharacterEntry) }
})

function makeBundle(): LiveEntryBundle & {
  onRoomEntered: LiveEntryParts['onRoomEntered']
  onRoomLeft: LiveEntryParts['onRoomLeft']
  whenUnfenced: ReturnType<typeof vi.fn>
  peekPending: ReturnType<typeof vi.fn>
} {
  return {
    characterRepo: {
      findById: vi.fn((id: string) => Promise.resolve(makeCharacter({ _id: id }))),
      hydrateInventory: vi.fn(() => Promise.resolve([])),
    },
    liveRegistry: createLiveCharacterRegistry(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    peekPending: vi.fn((): unknown => undefined),
    peekPendingObjects: () => [],
    whenUnfenced: vi.fn((): Promise<void> => Promise.resolve()),
    now: () => 0,
    logger: { warn: vi.fn(), error: vi.fn() },
  }
}

function capturedDeps(): LiveCharacterEntryDeps {
  const create = vi.mocked(entryModule.createLiveCharacterEntry)
  expect(create).toHaveBeenCalledTimes(1)
  return create.mock.calls[0]![0]
}

describe('assembleLiveEntry', () => {
  const rooms = new Map<number, RoomNode>([[1, makeRoom({ roomId: 1 })]])
  const resolveRoom = (roomId: number): RoomNode | undefined => rooms.get(roomId)

  const makeParts = (
    hooks: Pick<LiveEntryParts, 'onRoomEntered' | 'onRoomLeft'>,
  ): LiveEntryParts => ({
    resolveRoom,
    broadcastJoin: vi.fn(),
    broadcastLeave: vi.fn(),
    onRoomEntered: hooks.onRoomEntered,
    onRoomLeft: hooks.onRoomLeft,
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("whenUnfenced를 ('characters', id)로 좁혀 bundle에 위임한다", async () => {
    const bundle = makeBundle()
    assembleLiveEntry(bundle, makeParts(bundle))

    await capturedDeps().whenUnfenced('char-1')

    expect(bundle.whenUnfenced).toHaveBeenCalledTimes(1)
    expect(bundle.whenUnfenced).toHaveBeenCalledWith('characters', 'char-1')
  })

  it("peekPending을 'characters'로 좁혀 진입 코어에 넘긴다", () => {
    const bundle = makeBundle()
    const snapshot = { gold: 5 }
    bundle.peekPending.mockReturnValue(snapshot)
    assembleLiveEntry(bundle, makeParts(bundle))

    expect(capturedDeps().peekPendingCharacter('char-1')).toBe(snapshot)
    expect(bundle.peekPending).toHaveBeenCalledWith('characters', 'char-1')
  })

  it('presence 방송기·방 리졸버·묶음 seam 참조를 그대로 전달한다', () => {
    const bundle = makeBundle()
    const broadcastJoin = vi.fn()
    const broadcastLeave = vi.fn()
    assembleLiveEntry(bundle, { ...makeParts(bundle), broadcastJoin, broadcastLeave })

    const deps = capturedDeps()
    expect(deps.broadcastJoin).toBe(broadcastJoin)
    expect(deps.broadcastLeave).toBe(broadcastLeave)
    expect(deps.resolveRoom).toBe(resolveRoom)
    expect(deps.characterRepo).toBe(bundle.characterRepo)
    expect(deps.liveRegistry).toBe(bundle.liveRegistry)
    expect(deps.onRoomEntered).toBe(bundle.onRoomEntered)
    expect(deps.onRoomLeft).toBe(bundle.onRoomLeft)
    expect(deps.peekPendingObjects).toBe(bundle.peekPendingObjects)
    expect(deps.now).toBe(bundle.now)
    expect(deps.shiftTimers).toBe(shiftCharacterTimers)
    expect(deps.logger).toBe(bundle.logger)
  })

  it('방 훅은 묶음이 아니라 parts에서 받는다', () => {
    const hooks = { onRoomEntered: vi.fn(), onRoomLeft: vi.fn() }
    assembleLiveEntry(makeBundle(), makeParts(hooks))

    const deps = capturedDeps()
    expect(deps.onRoomEntered).toBe(hooks.onRoomEntered)
    expect(deps.onRoomLeft).toBe(hooks.onRoomLeft)
  })

  it('조립된 진입 코어의 hydrate가 fence 대기 뒤 저장소를 읽는다', async () => {
    const bundle = makeBundle()
    const entry = assembleLiveEntry(bundle, makeParts(bundle))

    const live = await entry.hydrate('char-1')

    expect(live.character._id).toBe('char-1')
    expect(bundle.whenUnfenced).toHaveBeenCalledWith('characters', 'char-1')
    expect(bundle.peekPending).toHaveBeenCalledWith('characters', 'char-1')
  })
})
