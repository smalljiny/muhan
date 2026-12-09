import { describe, it, expect, expectTypeOf, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { emitEntryView, type SessionLiveWorld } from './liveWorldEntry.js'

/**
 * 유효 엔트리 — character:stats가 `class`·`level`에서 최대치를 파생하므로 스키마를 통과한 완전한
 * 문서를 쓴다(최소 형태 캐스트로는 파생 값을 검증할 수 없다).
 */
function makePlaced(currentRoom: number): LiveCharacter {
  return {
    character: makeCharacter({ _id: 'char-1', currentRoom }),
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
  it('world:room → inventory:snapshot{entry} → character:stats 순서로 유효 엔트리에서 투영해 보낸다', () => {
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
    const placed = makePlaced(7)

    emitEntryView(liveWorld, placed, (e) => void events.push(e))

    // 관찰자는 진입하는 본인이다 — 숨은 점유자 필터가 본인 기준으로 걸린다(#247).
    expect(liveWorld.roomSummary).toHaveBeenCalledWith(7, 'char-1')
    expect(events).toEqual([
      { type: 'world:room', ...view },
      {
        type: 'inventory:snapshot',
        reason: 'entry',
        items: [{ id: 'obj-1', name: '단검', equipped: false, slot: null }],
      },
      characterStatsEvent(placed.character),
    ])
  })

  it('방이 미해석이면 world:room만 생략하고 인벤 스냅샷·스탯 스냅샷을 보낸다', () => {
    const events: ServerEvent[] = []

    emitEntryView(makeLiveWorld(undefined), makePlaced(404), (e) => void events.push(e))

    expect(events.map((e) => e.type)).toEqual(['inventory:snapshot', 'character:stats'])
  })
})

describe('SessionLiveWorld.roomSummary 타입', () => {
  it('반환 타입은 refresh를 포함한 world:room 페이로드 | undefined 기존 표현과 같다', () => {
    expectTypeOf<ReturnType<SessionLiveWorld['roomSummary']>>().toEqualTypeOf<
      Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type'> | undefined
    >()
  })
})
