import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type RoomNode, type ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { MINVIS } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { flagsHex, makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import type { OnCreatureWandered } from '../world/wanderNoticeBinding.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — 배회 통지 핸들러 연결.
 *
 * 팩토리가 공유 방 송신기·flags 리졸버로 핸들러를 만들어 묶음의 `bindCreatureWandered`에 1회 꽂는지, 그 핸들러가
 * 방 점유자에게 `world:wandered`를 보내는지를 고정한다. creatureTick·randomSpawn 슬롯까지 관통하는 경로는
 * `creatureTickLiveWorld.wanderNotice.integration.test.ts`가 검증한다.
 */

const ROOM_ID = 100
const NOW_TICK = 7

function makeFixture() {
  const bind = vi.fn<(handler: OnCreatureWandered) => void>()
  const send = vi.fn<(characterId: string, event: ServerEvent) => void>()
  const room = makeRoom({ roomId: ROOM_ID, occupants: new Set(['p1', 'p2']) })
  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map<number, RoomNode>([[ROOM_ID, room]]),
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
    now: () => NOW_TICK,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    bindCreatureWandered: bind,
    logger: { warn: vi.fn(), error: vi.fn() },
  }
  return { bundle, bind, send, room }
}

function boundHandler(bind: ReturnType<typeof makeFixture>['bind']): OnCreatureWandered {
  expect(bind).toHaveBeenCalledTimes(1)
  const handler = bind.mock.calls[0]?.[0]
  if (handler === undefined) throw new Error('배회 통지 핸들러가 꽂히지 않았다')
  return handler
}

describe('createLiveWorldWiring — 배회 통지 핸들러', () => {
  it('묶음의 bindCreatureWandered로 핸들러를 1회 꽂는다', () => {
    const { bundle, bind } = makeFixture()

    createLiveWorldWiring(bundle)

    expect(bind).toHaveBeenCalledTimes(1)
  })

  it('bindCreatureWandered가 없는 묶음도 조립된다(부분 조립)', () => {
    const { bundle } = makeFixture()
    const { bindCreatureWandered: _omit, ...partial } = bundle

    expect(() => createLiveWorldWiring(partial)).not.toThrow()
  })

  it('핸들러는 그 방 점유자 모두에게 world:wandered를 보낸다', () => {
    const { bundle, bind, send, room } = makeFixture()
    createLiveWorldWiring(bundle, { sendToCharacter: send })

    boundHandler(bind)(room, makeCreature(`${ROOM_ID}:c0`, '건달'), { change: 'arrived', count: 2 })

    const event = {
      type: 'world:wandered',
      roomId: ROOM_ID,
      name: '건달',
      change: { change: 'arrived', count: 2 },
    }
    expect(send.mock.calls).toEqual([
      ['p1', event],
      ['p2', event],
    ])
  })

  it('투명 몬스터의 퇴장은 라이브 문서에 은둔감지술(SDINVI)이 있는 사람에게만 보낸다', () => {
    const { bundle, bind, send, room } = makeFixture()
    bundle.liveRegistry.register({
      character: makeCharacter({ _id: 'p1', name: '갑돌' }),
      inventory: [],
    })
    bundle.liveRegistry.register({
      character: makeCharacter({
        _id: 'p2',
        name: '을순',
        buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW_TICK + 100 } },
      }),
      inventory: [],
    })
    createLiveWorldWiring(bundle, { sendToCharacter: send })

    const invisible = makeCreature(`${ROOM_ID}:c0`, '건달', { flags: flagsHex(MINVIS) })
    boundHandler(bind)(room, invisible, { change: 'left' })

    expect(send.mock.calls.map(([to]) => to)).toEqual(['p2'])
  })

  it('transport가 없으면 핸들러는 아무것도 보내지 않고 던지지 않는다', () => {
    const { bundle, bind, room } = makeFixture()
    createLiveWorldWiring(bundle)
    const handler = boundHandler(bind)

    expect(() => handler(room, makeCreature('100:c0', '건달'), { change: 'left' })).not.toThrow()
  })
})
