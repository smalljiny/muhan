import { describe, it, expect, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import type { OnRoomChanged } from '../world/roomChangedBinding.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'

/**
 * liveWorldWiring — 방 표시 변화 통지 핸들러 연결.
 *
 * 팩토리가 presence 방송기·라운드 통지기와 **같은** 방 송신기·이름 리졸버로 핸들러를 만들어 묶음의
 * `bindRoomChanged`에 1회 꽂는지, 그 핸들러가 방 점유자에게만 `world:room`을 보내는지를 고정한다.
 * creatureTick·randomSpawn 슬롯까지 관통하는 경로는 `creatureTickLiveWorld.roomRefresh.integration.test.ts`가 검증한다.
 */

const ROOM_ID = 100

function makeFixture() {
  const bind = vi.fn<(handler: OnRoomChanged) => void>()
  const send = vi.fn<(characterId: string, event: ServerEvent) => void>()
  const room = makeRoom({ roomId: ROOM_ID, occupants: new Set(['p1']) })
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
    now: () => 7,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    bindRoomChanged: bind,
    logger: { warn: vi.fn(), error: vi.fn() },
  }
  return { bundle, bind, send, room }
}

function boundHandler(bind: ReturnType<typeof makeFixture>['bind']): OnRoomChanged {
  expect(bind).toHaveBeenCalledTimes(1)
  const handler = bind.mock.calls[0]?.[0]
  if (handler === undefined) throw new Error('방 변화 핸들러가 꽂히지 않았다')
  return handler
}

describe('createLiveWorldWiring — 방 표시 변화 통지 핸들러', () => {
  it('묶음의 bindRoomChanged로 핸들러를 1회 꽂는다', () => {
    const { bundle, bind } = makeFixture()

    createLiveWorldWiring(bundle)

    expect(bind).toHaveBeenCalledTimes(1)
  })

  it('bindRoomChanged가 없는 묶음도 조립된다(부분 조립)', () => {
    const { bundle } = makeFixture()
    const { bindRoomChanged: _omit, ...partial } = bundle

    expect(() => createLiveWorldWiring(partial)).not.toThrow()
  })

  it('핸들러는 그 방 점유자에게 현재 몬스터 목록을 담은 world:room을 보낸다', () => {
    const { bundle, bind, send, room } = makeFixture()
    createLiveWorldWiring(bundle, { sendToCharacter: send })
    room.creatures.push(makeCreature(`${ROOM_ID}:c0`, '들쥐'))

    boundHandler(bind)(room)

    expect(send).toHaveBeenCalledTimes(1)
    const [to, event] = send.mock.calls[0] ?? []
    expect(to).toBe('p1')
    expect(event?.type).toBe('world:room')
    if (event?.type !== 'world:room') return
    expect(event.roomId).toBe(ROOM_ID)
    expect(event.creatures.map((c) => c.instanceId)).toEqual([`${ROOM_ID}:c0`])
  })

  it('핸들러는 수신자마다 그 관찰자 기준으로 숨은 점유자를 뺀 world:room을 보낸다(#247)', () => {
    const { bundle, bind, send, room } = makeFixture()
    room.occupants.add('p2')
    bundle.liveRegistry.register({
      character: makeCharacter({ _id: 'p1', name: '갑돌' }),
      inventory: [],
    })
    bundle.liveRegistry.register({
      character: makeCharacter({ _id: 'p2', name: '을순', hidden: { until: 100 } }),
      inventory: [],
    })
    createLiveWorldWiring(bundle, { sendToCharacter: send })

    boundHandler(bind)(room)

    const occupantsOf = (to: string): string[] => {
      const event = send.mock.calls.find(([id]) => id === to)?.[1]
      if (event?.type !== 'world:room') throw new Error(`${to}가 world:room을 받지 않았다`)
      return event.occupants.map((o) => o.characterId)
    }
    expect(occupantsOf('p1')).toEqual(['p1'])
    expect(occupantsOf('p2')).toEqual(['p1', 'p2'])
  })

  it('transport가 없으면 핸들러는 아무것도 보내지 않고 던지지 않는다', () => {
    const { bundle, bind, room } = makeFixture()
    createLiveWorldWiring(bundle)

    expect(() => boundHandler(bind)(room)).not.toThrow()
  })
})
