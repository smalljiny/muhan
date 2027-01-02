import { describe, it, expect, expectTypeOf, vi } from 'vitest'
import { SPELL_NO, resolveHpMax, setKnown, type ServerEvent } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { characterSpellsEvent } from '../characterSpellsEvent.js'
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

/** 진입 시점 틱(`SessionLiveWorld.now`) — `character:stats` 유효 최대치 판정 기준. */
const NOW = 5000

/** `combatState`는 주지 않으면 해석되지 않은 방처럼 `undefined`다. */
function makeLiveWorld(
  summary: ReturnType<SessionLiveWorld['roomSummary']>,
  combatState?: ReturnType<SessionLiveWorld['combatState']>,
): SessionLiveWorld {
  return {
    hydrate: vi.fn(),
    place: vi.fn((l: LiveCharacter) => l),
    isFresh: () => true,
    captureRelease: (_characterId, run) => ({ result: run(), released: undefined }),
    roomSummary: vi.fn(() => summary),
    now: vi.fn(() => NOW),
    combatState: vi.fn(() => combatState),
  }
}

describe('emitEntryView', () => {
  it('world:room → inventory:snapshot{entry} → character:spells → character:stats → combat:state 순서로 유효 엔트리에서 투영해 보낸다', () => {
    const view = {
      roomId: 7,
      name: '방-7',
      longDesc: '',
      exits: ['북'],
      exitPlaces: [null],
      occupants: [],
      items: [],
      creatures: [],
      trainingClass: null,
      services: [],
    }
    const fighting = { type: 'combat:state' as const, fighting: true, opponentIds: ['7:m0'] }
    const liveWorld = makeLiveWorld(view, fighting)
    const events: ServerEvent[] = []
    const placed = makePlaced(7)

    emitEntryView(liveWorld, placed, (e) => void events.push(e))

    // 관찰자는 진입하는 본인이다 — 숨은 점유자 필터가 본인 기준으로 걸린다(#247).
    expect(liveWorld.roomSummary).toHaveBeenCalledWith(7, 'char-1')
    expect(liveWorld.combatState).toHaveBeenCalledWith('char-1')
    expect(events).toEqual([
      { type: 'world:room', ...view },
      {
        type: 'inventory:snapshot',
        reason: 'entry',
        items: [{ id: 'obj-1', name: '단검', equipped: false, slot: null }],
      },
      { type: 'character:spells', spells: [] },
      characterStatsEvent(placed.character, NOW),
      fighting,
    ])
  })

  it('character:spells는 유효 엔트리가 배운 주문을 싣는다', () => {
    const base = makeCharacter({ _id: 'char-1' })
    const spells = setKnown(base.spells, SPELL_NO.SVIGOR)
    const events: ServerEvent[] = []

    emitEntryView(
      makeLiveWorld(undefined),
      { character: { ...base, spells }, inventory: [] },
      (e) => void events.push(e),
    )

    const sent = events.filter((e) => e.type === 'character:spells')
    expect(sent).toEqual([characterSpellsEvent(spells)])
    expect(sent[0]?.spells.map(({ name }) => name)).toEqual(['회복'])
  })

  it('방이 미해석이면 world:room과 combat:state를 생략하고 인벤·주문 목록·스탯 스냅샷을 보낸다', () => {
    const events: ServerEvent[] = []

    emitEntryView(makeLiveWorld(undefined), makePlaced(404), (e) => void events.push(e))

    expect(events.map((e) => e.type)).toEqual([
      'inventory:snapshot',
      'character:spells',
      'character:stats',
    ])
  })

  it('character:stats는 liveWorld.now() 1회 시점으로 활성 잠력격발 유효 최대치(+100)를 싣는다', () => {
    const liveWorld = makeLiveWorld(undefined)
    const placed: LiveCharacter = {
      character: makeCharacter({ _id: 'char-1', upDmg: { until: NOW, readyAt: NOW + 1080 } }),
      inventory: [],
    }
    const events: ServerEvent[] = []

    emitEntryView(liveWorld, placed, (e) => void events.push(e))

    expect(liveWorld.now).toHaveBeenCalledTimes(1)
    expect(events.at(-1)).toEqual(characterStatsEvent(placed.character, NOW))
    expect(events.at(-1)).toMatchObject({ hpMax: resolveHpMax(placed.character) + 100 })
  })
})

describe('SessionLiveWorld.roomSummary 타입', () => {
  it('반환 타입은 refresh를 포함한 world:room 페이로드 | undefined 기존 표현과 같다', () => {
    expectTypeOf<ReturnType<SessionLiveWorld['roomSummary']>>().toEqualTypeOf<
      Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type'> | undefined
    >()
  })
})
