import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { WebSocket } from 'ws'
import {
  PROTOCOL_VERSION,
  type Character,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { SEED_ACCOUNT_ID, SEED_CHARACTER_ID } from '../auth/seedSessionAuth.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import type { LiveWorldWiringBundle } from './liveWorldWiring.js'
import { makeGate, type Gate } from './reconnectRevert.testutil.js'
import {
  buildSeededApp,
  createMessageReader,
  DEFAULT_TEST_ORIGIN,
  injectAuthedWS,
  type MessageReader,
} from './wsTestClient.testutil.js'

/**
 * 겹친 로그인(#421)을 실제 plugin과 소켓 둘로 재현한다. 두 소켓이 같은 캐릭터를 함께 고르고, 늦은 쪽의
 * 저장소 읽기를 붙잡아 둔 채 앞 소켓이 방을 옮기고 물건을 버린다. 저장소와 저장 대기열만 가짜다.
 */
const ROOM_START = 11
const ROOM_DEST = 12
const EXIT = '동'
const KEPT = 'obj-kept'
const DROPPED = 'obj-dropped'

interface Harness {
  readonly bundle: LiveWorldWiringBundle
  readonly start: RoomNode
  readonly dest: RoomNode
  /** 저장소 읽기 순서대로의 게이트 — 열기 전에는 그 읽기가 끝나지 않는다. */
  readonly reads: readonly { readonly reached: Gate; readonly opened: Gate }[]
}

function ownedItem(id: string, name: string): ObjectInstance {
  return makeObjectInstance({ _id: id, name, owner: { type: 'character', id: SEED_CHARACTER_ID } })
}

function makeHarness(): Harness {
  const stored: Character = makeCharacter({
    _id: SEED_CHARACTER_ID,
    accountId: SEED_ACCOUNT_ID,
    currentRoom: ROOM_START,
  })
  const start = makeRoom({
    roomId: ROOM_START,
    name: '출발 방',
    exits: [makeExitTo(EXIT, ROOM_DEST)],
  })
  const dest = makeRoom({ roomId: ROOM_DEST, name: '도착 방' })
  const reads = [0, 1].map(() => ({ reached: makeGate(), opened: makeGate() }))
  let readIndex = 0

  // 가짜 저장 대기열 — flush하지 않으므로 저장소 문서는 끝까지 처음 값이다.
  const queue = new Map<string, unknown>()
  const enqueue = (collection: string, id: string, snapshot: unknown): void => {
    queue.set(`${collection}:${id}`, snapshot)
  }

  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map([
      [ROOM_START, start],
      [ROOM_DEST, dest],
    ]),
    liveRegistry: createLiveCharacterRegistry(),
    characterRepo: {
      findById: async () => {
        const read = reads[readIndex++]
        read?.reached.open()
        await read?.opened.promise
        return structuredClone(stored)
      },
      hydrateInventory: () =>
        Promise.resolve([ownedItem(KEPT, '단검'), ownedItem(DROPPED, '방패')]),
    },
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty: enqueue,
    markDirtyRelocating: enqueue,
    peekPending: (collection, id) => queue.get(`${collection}:${id}`),
    peekPendingObjects: () =>
      [...queue].filter(([key]) => key.startsWith('objects:')).map(([, snapshot]) => snapshot),
    whenUnfenced: () => Promise.resolve(),
    currentHour: () => 12,
    now: () => 0,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn() },
  }
  return { bundle, start, dest, reads }
}

interface Client {
  readonly ws: WebSocket
  readonly reader: MessageReader
  send(command: Record<string, unknown>): void
}

/** 캐릭터 선택 직전까지 간다. */
async function connect(app: ReturnType<typeof buildSeededApp>): Promise<Client> {
  const ws = await injectAuthedWS(app)
  const reader = createMessageReader(ws)
  const send = (command: Record<string, unknown>): void => ws.send(JSON.stringify(command))
  await nextOf(reader, 'system:hello')
  send({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION })
  await nextOf(reader, 'session:characterList')
  return { ws, reader, send }
}

/** 그 타입이 나올 때까지 읽는다. 오류 이벤트는 건너뛰지 않고 드러낸다. */
async function nextOf<T extends ServerEvent['type']>(
  reader: MessageReader,
  type: T,
): Promise<Extract<ServerEvent, { type: T }>> {
  for (;;) {
    const event = await reader.next()
    if (event.type === type) return event as Extract<ServerEvent, { type: T }>
    if (event.type === 'error') throw new Error(`${type} 대기 중 오류: ${event.message}`)
  }
}

describe('겹친 로그인의 인계 (실제 plugin)', () => {
  let savedEnv: NodeJS.ProcessEnv

  beforeEach(() => {
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_RECONNECT_GRACE_MS = '60000'
    resetConfigForTests()
  })

  afterEach(() => {
    process.env = savedEnv
    resetConfigForTests()
  })

  it('늦게 읽은 소켓은 앞 소켓의 마지막 방과 소지품으로 시작하고, 버린 물건은 바닥에만 있다', async () => {
    const h = makeHarness()
    const app = buildSeededApp({ liveWorldDeps: h.bundle })
    await app.ready()
    try {
      const a = await connect(app)
      const b = await connect(app)
      const select = { type: 'session:selectCharacter', characterId: SEED_CHARACTER_ID }

      // 두 소켓 모두 저장소 읽기에서 멈춘 뒤 앞 소켓만 들여보낸다.
      a.send(select)
      await h.reads[0]?.reached.promise
      b.send(select)
      await h.reads[1]?.reached.promise
      h.reads[0]?.opened.open()
      await nextOf(a.reader, 'character:stats')

      a.send({ type: 'world:move', direction: EXIT })
      await nextOf(a.reader, 'world:room')
      a.send({ type: 'item:drop', objectId: DROPPED })
      const lastRoomOfA = await nextOf(a.reader, 'world:room')
      expect(lastRoomOfA.roomId).toBe(ROOM_DEST)
      expect(lastRoomOfA.items.map((item) => item.name)).toEqual(['방패'])

      h.reads[1]?.opened.open()
      const roomOfB = await nextOf(b.reader, 'world:room')
      const inventoryOfB = await nextOf(b.reader, 'inventory:snapshot')
      await nextOf(b.reader, 'character:stats')

      const live = h.bundle.liveRegistry.get(SEED_CHARACTER_ID)
      expect({
        room: roomOfB,
        inventory: inventoryOfB.items.map((item) => item.id),
        liveRoom: live?.character.currentRoom,
        liveInventory: live?.inventory.map((item) => item._id),
        startOccupants: [...h.start.occupants],
        destOccupants: [...h.dest.occupants],
        startFloor: h.start.items.map((item) => item.name),
        destFloor: h.dest.items.map((item) => item.name),
      }).toEqual({
        room: lastRoomOfA,
        inventory: [KEPT],
        liveRoom: ROOM_DEST,
        liveInventory: [KEPT],
        startOccupants: [],
        destOccupants: [SEED_CHARACTER_ID],
        startFloor: [],
        destFloor: ['방패'],
      })
    } finally {
      // 실패해도 남은 게이트·타이머가 스위트를 붙잡지 않게 푼다.
      for (const read of h.reads) read.opened.open()
      app.wsShutdown.markShuttingDown()
      app.wsShutdown.converge()
      await app.close()
    }
  })
})
