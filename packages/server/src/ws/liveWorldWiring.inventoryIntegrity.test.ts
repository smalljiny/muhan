import { describe, it, expect, vi } from 'vitest'
import type { ObjectInstance, RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../items/objectFixtures.testutil.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — 세션 진입 시 아이템 결합 실패 관측(스펙 §3.5 G3·OQ3).
 *
 * 진입 래퍼 `entry.place`가 라이브 엔트리를 **새로 등록할 때만** 인벤토리를 진단해 종류별 경고를 남기는지,
 * grace 재접속(멱등 조기 반환)에서는 반복하지 않는지, 로그가 던져도 진입(전투상태 등록)이 끝나는지를
 * `hydrate → place` 경로로 고정한다.
 */

const ROOM_ID = 3
const CHARACTER_ID = 'char-1'
const KNOWN_OBJNUM = 100

/** 템플릿 미해석 1건 + 착용인데 slot 무효 1건 + 정상 1건. */
const MIXED_INVENTORY: readonly ObjectInstance[] = [
  makeObjectInstance({ _id: 'orphan', objnum: 999 }),
  makeObjectInstance({ _id: 'broken', objnum: KNOWN_OBJNUM, equipped: true, slot: null }),
  makeObjectInstance({ _id: 'ok', objnum: KNOWN_OBJNUM, equipped: true, slot: 2 }),
]

type LogFn = (context: Record<string, unknown>, message: string) => void

interface Fixture {
  readonly bundle: LiveWorldWiringBundle
  readonly warn: ReturnType<typeof vi.fn<LogFn>>
  readonly error: ReturnType<typeof vi.fn>
}

function makeFixture(inventory: readonly ObjectInstance[]): Fixture {
  const warn = vi.fn<LogFn>()
  const error = vi.fn()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map<number, RoomNode>([[ROOM_ID, makeRoom({ roomId: ROOM_ID })]]),
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: () => Promise.resolve(makeCharacter({ _id: CHARACTER_ID, currentRoom: ROOM_ID })),
      hydrateInventory: () => Promise.resolve([...inventory]),
    },
    objectTemplates: makeTemplateIndex([
      makeObjectTemplate({ objnum: KNOWN_OBJNUM, flags: NO_FLAGS }),
    ]),
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty: vi.fn(),
    peekPending: () => undefined,
    currentHour: () => 12,
    now: () => 7,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    logger: { warn, error },
  }
  return { bundle, warn, error }
}

/** 세션 진입 경로 그대로 `hydrate → place`를 한 번 실행한다. */
async function enter(wiring: ReturnType<typeof createLiveWorldWiring>): Promise<void> {
  const { entry } = wiring.liveWorldBinding
  entry.place(await entry.hydrate(CHARACTER_ID))
}

describe('createLiveWorldWiring — 세션 진입 아이템 결합 관측(G3)', () => {
  it('미해석·무효 slot이 섞인 인벤토리로 진입하면 종류별 warn 1건씩 2회를 남긴다', async () => {
    const { bundle, warn } = makeFixture(MIXED_INVENTORY)

    await enter(createLiveWorldWiring(bundle))

    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
      { characterId: CHARACTER_ID, count: 1, items: [{ _id: 'orphan', objnum: 999, slot: null }] },
      {
        characterId: CHARACTER_ID,
        count: 1,
        items: [{ _id: 'broken', objnum: KNOWN_OBJNUM, slot: null }],
      },
    ])
  })

  it('정상 인벤토리로 진입하면 warn이 없다', async () => {
    const { bundle, warn } = makeFixture([MIXED_INVENTORY[2] as ObjectInstance])

    await enter(createLiveWorldWiring(bundle))

    expect(warn).not.toHaveBeenCalled()
  })

  it('같은 캐릭터로 다시 hydrate → place(grace 재접속, 엔트리 등록 유지)하면 warn을 반복하지 않는다', async () => {
    const { bundle, warn } = makeFixture(MIXED_INVENTORY)
    const wiring = createLiveWorldWiring(bundle)
    await enter(wiring)
    expect(warn).toHaveBeenCalledTimes(2)

    await enter(wiring)

    expect(bundle.liveRegistry.get(CHARACTER_ID)).toBeDefined()
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('release 뒤 새로 진입하면(신규 등록) 다시 남긴다', async () => {
    const { bundle, warn } = makeFixture(MIXED_INVENTORY)
    const wiring = createLiveWorldWiring(bundle)
    await enter(wiring)

    wiring.liveWorldBinding.entry.release(CHARACTER_ID)
    await enter(wiring)

    expect(warn).toHaveBeenCalledTimes(4)
  })

  it('logger.warn이 던져도 place는 던지지 않고 전투상태가 등록된다', async () => {
    const { bundle, warn, error } = makeFixture(MIXED_INVENTORY)
    warn.mockImplementation(() => {
      throw new Error('로거 실패')
    })
    const wiring = createLiveWorldWiring(bundle)

    await expect(enter(wiring)).resolves.toBeUndefined()

    expect(bundle.liveRegistry.get(CHARACTER_ID)).toBeDefined()
    expect(wiring.combatRegistry.get(CHARACTER_ID)).toBeDefined()
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'inventoryIntegrity', characterId: CHARACTER_ID }),
      expect.any(String),
    )
  })
})
