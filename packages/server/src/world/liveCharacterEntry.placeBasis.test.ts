import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { makeCharacter } from './characterFixtures.testutil.js'
import { createLiveCharacterEntry } from './liveCharacterEntry.js'
import { createLiveCharacterRegistry, type LiveCharacter } from './liveCharacterRegistry.js'
import { makeRoom } from './roomFixtures.testutil.js'

/**
 * `place`의 기준 — 라이브에 등록된 엔트리가 있으면 인자가 아니라 그 엔트리다(#421). 겹친 읽기의 인자는 방까지
 * 옛 값일 수 있어, 인자의 방으로 점유를 판정하면 옛 문서를 등록하고 두 방을 점유한다.
 */
const CHAR = 'char-1'
const ROOM_OLD = 1
const ROOM_NEW = 2

function makeLive(currentRoom: number): LiveCharacter {
  return { character: makeCharacter({ _id: CHAR, currentRoom }), inventory: [] }
}

function setup() {
  const oldRoom = makeRoom({ roomId: ROOM_OLD })
  const newRoom = makeRoom({ roomId: ROOM_NEW })
  const rooms = new Map<number, RoomNode>([
    [ROOM_OLD, oldRoom],
    [ROOM_NEW, newRoom],
  ])
  const registry = createLiveCharacterRegistry()
  const broadcastJoin = vi.fn()
  const onRoomEntered = vi.fn()
  const entry = createLiveCharacterEntry({
    characterRepo: {
      findById: () => Promise.resolve(null),
      hydrateInventory: () => Promise.resolve([]),
    },
    liveRegistry: registry,
    resolveRoom: (roomId) => rooms.get(roomId),
    onRoomEntered,
    onRoomLeft: vi.fn(),
    broadcastJoin,
    broadcastLeave: vi.fn(),
    peekPendingCharacter: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    now: () => 0,
    shiftTimers: (character) => character,
    logger: { warn: vi.fn(), error: vi.fn() },
  })
  return { entry, registry, oldRoom, newRoom, broadcastJoin, onRoomEntered }
}

describe('place의 기준 엔트리', () => {
  it('등록된 엔트리가 다른 방을 점유 중이면 인자를 버리고 그 엔트리를 돌려준다', () => {
    const t = setup()
    const registered = makeLive(ROOM_NEW)
    t.entry.place(registered)
    t.broadcastJoin.mockClear()
    t.onRoomEntered.mockClear()

    expect(t.entry.place(makeLive(ROOM_OLD))).toBe(registered)

    expect(t.registry.get(CHAR)).toBe(registered)
    expect([...t.oldRoom.occupants]).toEqual([])
    expect([...t.newRoom.occupants]).toEqual([CHAR])
    expect(t.broadcastJoin).not.toHaveBeenCalled()
    expect(t.onRoomEntered).not.toHaveBeenCalled()
  })

  it('등록만 되고 점유가 없으면 등록된 엔트리의 방에 배치하고 알린다', () => {
    const t = setup()
    const registered = makeLive(ROOM_NEW)
    t.registry.register(registered)

    expect(t.entry.place(makeLive(ROOM_OLD))).toBe(registered)

    expect(t.registry.get(CHAR)).toBe(registered)
    expect([...t.oldRoom.occupants]).toEqual([])
    expect([...t.newRoom.occupants]).toEqual([CHAR])
    const actor = { characterId: CHAR, currentRoomId: ROOM_NEW }
    expect(t.broadcastJoin.mock.calls).toEqual([[t.newRoom, actor, { change: 'entered' }]])
    expect(t.onRoomEntered.mock.calls).toEqual([[t.newRoom, actor]])
  })
})
