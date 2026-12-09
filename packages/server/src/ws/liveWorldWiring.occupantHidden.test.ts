import { describe, it, expect, vi, afterEach } from 'vitest'
import type { RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { createCombatRoundNotifier } from './combatRoundNotifier.js'
import { createHealthPulseHandler } from './healthPulseWiring.js'
import { createRoomChangedNotifier } from './roomChangedNotifier.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — 노출되지 않는 world:room 생산자(라운드 통지기·health-pulse 부활 알림·방 변화 통지기)도
 * 노출된 deps와 **같은** 점유자 은신 판정(`isOccupantHidden`) 참조를 받는지 고정한다(#247 #3). 팩토리 인자를
 * 보려고 세 팩토리를 원본 동작 그대로의 spy로 감싼다.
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

function makeBundle(): LiveWorldWiringBundle {
  return {
    worldGraph: new Map<number, RoomNode>([[1, makeRoom({ roomId: 1 })]]),
    liveRegistry: createLiveCharacterRegistry(),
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
    currentHour: () => 12,
    now: () => 7,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    bindCombatTick: vi.fn(),
    bindHealthPulse: vi.fn(),
    bindUpDmgExpiry: vi.fn(),
    bindRoomChanged: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn() },
  }
}

describe('createLiveWorldWiring — 노출되지 않는 생산자의 isOccupantHidden 단일 참조', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('라운드 통지기·health-pulse 부활 알림·방 변화 통지기가 노출 deps와 같은 isOccupantHidden을 받는다', () => {
    const wiring = createLiveWorldWiring(makeBundle())
    const shared = wiring.liveWorldBinding.isOccupantHidden

    expect(vi.mocked(createCombatRoundNotifier)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createCombatRoundNotifier).mock.calls[0]?.[0].isOccupantHidden).toBe(shared)
    expect(vi.mocked(createHealthPulseHandler)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createHealthPulseHandler).mock.calls[0]?.[0].revival.isOccupantHidden).toBe(
      shared,
    )
    expect(vi.mocked(createRoomChangedNotifier)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createRoomChangedNotifier).mock.calls[0]?.[0].isOccupantHidden).toBe(shared)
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
