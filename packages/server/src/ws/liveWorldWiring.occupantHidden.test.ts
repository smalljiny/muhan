import { describe, it, expect, vi, afterEach } from 'vitest'
import { SPELL_NO, type RoomNode } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { createCombatRoundNotifier } from './combatRoundNotifier.js'
import { createHealthPulseHandler } from './healthPulseWiring.js'
import { createRoomChangedNotifier } from './roomChangedNotifier.js'
import { createWanderNoticeNotifier } from './wanderNoticeNotifier.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { buildSessionLiveWorld } from './liveWorldBinding.js'

/**
 * liveWorldWiring — 노출되지 않는 world:room 생산자(라운드 통지기·health-pulse 부활 알림·방 변화 통지기)와 배회
 * 통지기도 노출된 deps와 **같은** 캐릭터 flags 리졸버(`resolveActorFlags`) 참조를 받는지 고정한다(#247 #3). 팩토리
 * 인자를 보려고 네 팩토리를 원본 동작 그대로의 spy로 감싼다. 같은 리졸버가 라이브 문서의 은둔법(SINVIS)·은둔감지술
 * (SDINVI) 버프로 `world:room` 점유자 투명 필터를 움직이는지도 확인한다(#229).
 */

vi.mock('./combatRoundNotifier.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./combatRoundNotifier.js')>()
  return { ...actual, createCombatRoundNotifier: vi.fn(actual.createCombatRoundNotifier) }
})
vi.mock('./healthPulseWiring.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./healthPulseWiring.js')>()
  return { ...actual, createHealthPulseHandler: vi.fn(actual.createHealthPulseHandler) }
})
vi.mock('./roomChangedNotifier.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./roomChangedNotifier.js')>()
  return { ...actual, createRoomChangedNotifier: vi.fn(actual.createRoomChangedNotifier) }
})
vi.mock('./wanderNoticeNotifier.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./wanderNoticeNotifier.js')>()
  return { ...actual, createWanderNoticeNotifier: vi.fn(actual.createWanderNoticeNotifier) }
})

function makeBundle(
  worldGraph = new Map<number, RoomNode>([[1, makeRoom({ roomId: 1 })]]),
  liveRegistry = createLiveCharacterRegistry(),
): LiveWorldWiringBundle {
  return {
    worldGraph,
    liveRegistry,
    characterRepo: {
      findById: () => Promise.resolve(null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty: vi.fn(),
    markDirtyRelocating: vi.fn(),
    peekPending: () => undefined,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now: () => 7,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    bindCombatTick: vi.fn(),
    bindHealthPulse: vi.fn(),
    bindUpDmgExpiry: vi.fn(),
    bindRoomChanged: vi.fn(),
    bindCreatureWandered: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn() },
  }
}

describe('createLiveWorldWiring — 노출되지 않는 생산자의 resolveActorFlags 단일 참조', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('라운드 통지기·health-pulse 부활 알림·방 변화 통지기가 노출 deps와 같은 resolveActorFlags를 받는다', () => {
    const wiring = createLiveWorldWiring(makeBundle())
    const shared = wiring.liveWorldBinding.resolveActorFlags

    expect(vi.mocked(createCombatRoundNotifier)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createCombatRoundNotifier).mock.calls[0]?.[0].resolveActorFlags).toBe(shared)
    expect(vi.mocked(createHealthPulseHandler)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createHealthPulseHandler).mock.calls[0]?.[0].revival.resolveActorFlags).toBe(
      shared,
    )
    expect(vi.mocked(createRoomChangedNotifier)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createRoomChangedNotifier).mock.calls[0]?.[0].resolveActorFlags).toBe(shared)
  })

  it('배회 통지기가 노출 deps와 같은 resolveActorFlags를 받는다', () => {
    const wiring = createLiveWorldWiring(makeBundle())

    expect(vi.mocked(createWanderNoticeNotifier)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createWanderNoticeNotifier).mock.calls[0]?.[0].resolveActorFlags).toBe(
      wiring.liveWorldBinding.resolveActorFlags,
    )
  })

  it('라운드 통지기와 health-pulse 부활 알림은 노출 deps와 같은 이름 리졸버·presence 방송기를 받는다', () => {
    const wiring = createLiveWorldWiring(makeBundle())
    const notifierDeps = vi.mocked(createCombatRoundNotifier).mock.calls[0]?.[0]
    const pulseDeps = vi.mocked(createHealthPulseHandler).mock.calls[0]?.[0]

    expect(notifierDeps?.resolveCharacterName).toBe(wiring.liveWorldBinding.resolveCharacterName)
    expect(pulseDeps?.revival.resolveCharacterName).toBe(
      wiring.liveWorldBinding.resolveCharacterName,
    )
    expect(pulseDeps?.revival.presence).toBe(notifierDeps?.presence)
    expect(wiring.hideDeps.presence).toBe(notifierDeps?.presence)
  })
})

describe('createLiveWorldWiring — world:room 점유자 투명 필터(#229)', () => {
  const NOW = 7
  const ROOM_ID = 5

  function setup(): ReturnType<typeof buildSessionLiveWorld> {
    const room = makeRoom({ roomId: ROOM_ID, occupants: new Set(['ghost', 'plain', 'seer']) })
    const liveRegistry = createLiveCharacterRegistry()
    const at = { currentRoom: ROOM_ID }
    liveRegistry.register({
      character: makeCharacter({
        ...at,
        _id: 'ghost',
        name: '유령',
        buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } },
      }),
      inventory: [],
    })
    liveRegistry.register({
      character: makeCharacter({ ...at, _id: 'plain', name: '평범' }),
      inventory: [],
    })
    liveRegistry.register({
      character: makeCharacter({
        ...at,
        _id: 'seer',
        name: '감지',
        buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } },
      }),
      inventory: [],
    })
    const wiring = createLiveWorldWiring(
      makeBundle(new Map<number, RoomNode>([[ROOM_ID, room]]), liveRegistry),
    )
    return buildSessionLiveWorld(wiring.liveWorldBinding)
  }

  const idsFor = (liveWorld: ReturnType<typeof setup>, observerId: string): string[] | undefined =>
    liveWorld.roomSummary(ROOM_ID, observerId)?.occupants.map((o) => o.characterId)

  it('은둔법(SINVIS) 활성 점유자는 은둔감지술 없는 관찰자의 world:room에서 빠진다', () => {
    expect(idsFor(setup(), 'plain')).toEqual(['seer', 'plain'])
  })

  it('은둔감지술(SDINVI) 활성 관찰자와 투명한 본인에게는 남는다', () => {
    const liveWorld = setup()
    expect(idsFor(liveWorld, 'seer')).toEqual(['seer', 'ghost', 'plain'])
    expect(idsFor(liveWorld, 'ghost')).toEqual(['seer', 'ghost', 'plain'])
  })
})

describe('createLiveWorldWiring — 플레이어 지목 투명 게이트(#229)', () => {
  it('노출된 플레이어 리졸버 두 개가 같은 flags 리졸버로 은둔법 점유자를 감지 없는 관찰자에게서 뺀다', () => {
    const NOW = 7
    const room = makeRoom({ roomId: 5, occupants: new Set(['ghost', 'plain']) })
    const liveRegistry = createLiveCharacterRegistry()
    liveRegistry.register({
      character: makeCharacter({
        currentRoom: 5,
        _id: 'ghost',
        name: '유령',
        buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } },
      }),
      inventory: [],
    })
    liveRegistry.register({
      character: makeCharacter({ currentRoom: 5, _id: 'plain', name: '평범' }),
      inventory: [],
    })
    const wiring = createLiveWorldWiring(
      makeBundle(new Map<number, RoomNode>([[5, room]]), liveRegistry),
    )
    const plain = {
      characterId: 'plain',
      flags: wiring.liveWorldBinding.resolveActorFlags('plain'),
    }
    const self = { characterId: 'ghost', flags: wiring.liveWorldBinding.resolveActorFlags('ghost') }

    expect(wiring.resolveRoomPlayer(room, '유령', plain)).toBeUndefined()
    expect(wiring.resolveRoomPlayerById(room, 'ghost', plain)).toBeUndefined()
    expect(wiring.resolveRoomPlayer(room, '유령', self)).toBe('ghost')
    expect(wiring.resolveRoomPlayerById(room, 'ghost', self)).toBe('ghost')
  })
})
