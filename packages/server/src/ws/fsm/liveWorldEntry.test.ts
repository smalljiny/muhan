import { describe, it, expect, expectTypeOf, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { emitEntryView, type SessionLiveWorld } from './liveWorldEntry.js'

/** emitEntryView는 currentRoom·inventory만 읽는다 — 나머지 필드는 계약 밖이라 최소 형태로 둔다. */
function makePlaced(currentRoom: number): LiveCharacter {
  return {
    character: { _id: 'char-1', currentRoom } as unknown as Character,
    inventory: [makeObjectInstance({ _id: 'obj-1', name: '단검' })],
  }
}

function makeLiveWorld(summary: ReturnType<SessionLiveWorld['roomSummary']>): SessionLiveWorld {
  return {
    hydrate: vi.fn(),
    place: vi.fn((l: LiveCharacter) => l),
    roomSummary: vi.fn(() => summary),
  }
}

describe('emitEntryView', () => {
  it('유효 엔트리의 currentRoom으로 world:room을, 그 인벤으로 inventory:snapshot{entry}를 순서대로 보낸다', () => {
    const view = {
      roomId: 7,
      name: '방-7',
      longDesc: '',
      exits: ['북'],
      occupants: [],
      items: [],
      creatures: [],
    }
    const liveWorld = makeLiveWorld(view)
    const events: ServerEvent[] = []

    emitEntryView(liveWorld, makePlaced(7), (e) => void events.push(e))

    expect(liveWorld.roomSummary).toHaveBeenCalledWith(7)
    expect(events).toEqual([
      { type: 'world:room', ...view },
      {
        type: 'inventory:snapshot',
        reason: 'entry',
        items: [{ id: 'obj-1', name: '단검', equipped: false, slot: null }],
      },
    ])
  })

  it('방이 미해석이면 world:room을 생략하고 인벤 스냅샷만 보낸다', () => {
    const events: ServerEvent[] = []

    emitEntryView(makeLiveWorld(undefined), makePlaced(404), (e) => void events.push(e))

    expect(events.map((e) => e.type)).toEqual(['inventory:snapshot'])
  })
})

describe('SessionLiveWorld.roomSummary 타입', () => {
  it('반환 타입은 refresh를 포함한 world:room 페이로드 | undefined 기존 표현과 같다', () => {
    expectTypeOf<ReturnType<SessionLiveWorld['roomSummary']>>().toEqualTypeOf<
      Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type'> | undefined
    >()
  })
})
