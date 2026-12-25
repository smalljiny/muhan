import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — 설정·해제 의존(`optionsDeps`, #198)이 다른 명령 deps와 **같은** 레지스트리·마킹 인스턴스를
 * 싣는지 고정한다(#3). `liveWorldWiring.test.ts`가 800줄을 넘어 이 파일로 분리했다.
 */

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
    whenUnfenced: () => Promise.resolve(),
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

describe('createLiveWorldWiring — optionsDeps 단일 참조 (#198 #3)', () => {
  it('optionsDeps.markCharacterDirty는 moveDeps·묶음 노출 마킹과 같은 참조다', () => {
    const wiring = createLiveWorldWiring(makeBundle())

    expect(wiring.optionsDeps.markCharacterDirty).toBe(wiring.moveDeps.markCharacterDirty)
    expect(wiring.optionsDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
  })

  it('optionsDeps.liveRegistry는 묶음의 라이브 레지스트리 인스턴스다', () => {
    const bundle = makeBundle()

    const wiring = createLiveWorldWiring(bundle)

    expect(wiring.optionsDeps.liveRegistry).toBe(bundle.liveRegistry)
  })
})
