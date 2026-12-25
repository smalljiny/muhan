import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import {
  PROTOCOL_VERSION,
  serverEventSchema,
  type Character,
  type ExitEdge,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { buildApp } from '../app.js'
import { resetConfigForTests } from '../config/env.js'
import { InMemorySessionAuthAdapter } from '../auth/inMemorySessionAuthAdapter.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { XCLOSD, XCLOSS, XLOCKD, XLOCKS } from '../world/door.js'
import { DEFAULT_EXIT_INTERVAL_SEC } from '../world/worldGraph.js'
import { exitFlags } from '../world/roomFixtures.testutil.js'
import type { LiveWorldWiringBundle } from './liveWorldWiring.js'
import {
  injectAuthedWS,
  createMessageReader,
  DEFAULT_TEST_ORIGIN,
  type MessageReader,
} from './wsTestClient.testutil.js'

/**
 * `world:go` 소켓 경로 통합(스펙 D10, G1·G2) — `buildApp({ liveWorldDeps })` → injectWS → 실제 plugin 경로
 * (dispatch → 라우터의 `move` 블록에 등록된 go 핸들러 → 송신)를 지난다. 관찰자는 두 번째 계정의 실제 소켓이다.
 *
 * 합성 그래프: A —'문'→ B, A —'문짝'→ C. 이동자 X와 관찰자 Y가 A에서 시작한다. 잠금 시나리오는 B로 가는
 * '문'을 잠근(XLOCKS|XLOCKD|XCLOSS|XCLOSD) 그래프다.
 */

const COOKIE_X = 'go-cookie-x'
const COOKIE_Y = 'go-cookie-y'
const ACCOUNT_X = 'go-account-x'
const ACCOUNT_Y = 'go-account-y'
const X = 'go-char-x'
const Y = 'go-char-y'
const ROOM_A = 1
const ROOM_B = 2
const ROOM_C = 3

function makeCharacter(id: string, name: string, accountId: string): Character {
  return {
    _id: id,
    name,
    class: 4,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom: ROOM_A,
    hpCurrent: 42,
    mpCurrent: 15,
    level: 7,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId,
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

function makeRoom(roomId: number, exits: ExitEdge[] = []): RoomNode {
  return {
    roomId,
    name: `방-${roomId}`,
    shortDesc: '',
    longDesc: '',
    exits,
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

function makeExit(name: string, targetRoomId: number, flags = exitFlags()): ExitEdge {
  return { name, targetRoomId, flags, key: 0, ltime: 0, interval: DEFAULT_EXIT_INTERVAL_SEC }
}

interface Harness {
  app: FastifyInstance
  liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
}

/** A에 '문'(→B)·'문짝'(→C)이 있는 그래프로 두 계정 라이브 월드 앱을 만든다. 시계는 0 고정. */
function buildHarness(options: { lockDoor?: boolean } = {}): Harness {
  const doorFlags =
    options.lockDoor === true ? exitFlags(XLOCKS, XLOCKD, XCLOSS, XCLOSD) : exitFlags()
  const roomA = makeRoom(ROOM_A, [makeExit('문', ROOM_B, doorFlags), makeExit('문짝', ROOM_C)])
  const store = new Map<string, Character>([
    [X, makeCharacter(X, '가람', ACCOUNT_X)],
    [Y, makeCharacter(Y, '나래', ACCOUNT_Y)],
  ])
  const liveRegistry = createLiveCharacterRegistry()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map([
      [ROOM_A, roomA],
      [ROOM_B, makeRoom(ROOM_B)],
      [ROOM_C, makeRoom(ROOM_C)],
    ]),
    liveRegistry,
    characterRepo: {
      findById: (id) => Promise.resolve(store.get(id) ?? null),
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
    now: () => 0,
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn() },
  }
  const sessionAuth = new InMemorySessionAuthAdapter({
    cookieToAccount: { [COOKIE_X]: ACCOUNT_X, [COOKIE_Y]: ACCOUNT_Y },
    characters: {
      [ACCOUNT_X]: [{ characterId: X, name: '가람', class: 4, race: 1, level: 7 }],
      [ACCOUNT_Y]: [{ characterId: Y, name: '나래', class: 4, race: 1, level: 7 }],
    },
  })
  return { app: buildApp({ sessionAuth, liveWorldDeps: bundle }), liveRegistry }
}

interface Entered {
  ws: WebSocket
  reader: MessageReader
}

/** injectWS로 접속해 캐릭터를 고르고 진입 프레임 다섯(entered·room·inventory·spells·stats)까지 소비한다. */
async function enter(app: FastifyInstance, cookie: string, characterId: string): Promise<Entered> {
  const ws = await injectAuthedWS(app, { cookie })
  const reader = createMessageReader(ws)
  await reader.next() // system:hello
  ws.send(JSON.stringify({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION }))
  await reader.next() // session:characterList
  await reader.next() // session:prompt(selectCharacter)
  ws.send(JSON.stringify({ type: 'session:selectCharacter', characterId }))
  await reader.next() // session:entered
  await reader.next() // world:room
  await reader.next() // inventory:snapshot{reason:'entry'}
  await reader.next() // character:spells
  await reader.next() // character:stats
  return { ws, reader }
}

/** 조건을 만족하는 프레임이 올 때까지 모은다. 모든 프레임이 `serverEventSchema`를 통과하는지 함께 단언한다. */
async function collectUntil(
  reader: MessageReader,
  done: (frame: ServerEvent) => boolean,
): Promise<ServerEvent[]> {
  const frames: ServerEvent[] = []
  for (;;) {
    const frame = await reader.next()
    expect(serverEventSchema.safeParse(frame).success, JSON.stringify(frame)).toBe(true)
    frames.push(frame)
    if (done(frame)) return frames
  }
}

async function shutdown(app: FastifyInstance, ...sockets: WebSocket[]): Promise<void> {
  for (const ws of sockets) ws.terminate()
  app.wsShutdown.markShuttingDown()
  app.wsShutdown.converge()
  await app.close()
}

describe('world:go 소켓 경로', () => {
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

  it('접두·서수로 고른 둘째 출구로 이동하고 관찰자는 그 출구 이름으로 퇴장을 받는다', async () => {
    const h = buildHarness()
    await h.app.ready()
    const x = await enter(h.app, COOKIE_X, X)
    const y = await enter(h.app, COOKIE_Y, Y)
    // Y 진입으로 X가 받는 moved-in/entered 통지를 비운다.
    await collectUntil(x.reader, (f) => f.type === 'world:presence' && f.subject.characterId === Y)

    x.ws.send(JSON.stringify({ type: 'world:go', exit: '문', exitOrdinal: 2, id: 'g0' }))
    const moverFrames = await collectUntil(x.reader, (f) => f.type === 'world:room')
    const observerFrames = await collectUntil(
      y.reader,
      (f) => f.type === 'world:presence' && f.subject.characterId === X,
    )

    expect(moverFrames.filter((f) => f.type === 'error')).toEqual([])
    expect(moverFrames.at(-1)).toMatchObject({ type: 'world:room', roomId: ROOM_C })
    expect(h.liveRegistry.get(X)?.character.currentRoom).toBe(ROOM_C)
    expect(observerFrames.at(-1)).toMatchObject({
      type: 'world:presence',
      subject: { characterId: X },
      change: { change: 'moved-out', direction: '문짝' },
    })

    await shutdown(h.app, x.ws, y.ws)
  })

  it('잠긴 출구는 원문 문구와 상관 키로 거부하고 방이 그대로다', async () => {
    const h = buildHarness({ lockDoor: true })
    await h.app.ready()
    const x = await enter(h.app, COOKIE_X, X)

    x.ws.send(JSON.stringify({ type: 'world:go', exit: '문', id: 'g1' }))
    const frames = await collectUntil(x.reader, (f) => f.type === 'error')

    expect(frames.at(-1)).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '그 출구는 잠겨 있습니다.',
      correlationId: 'g1',
    })
    expect(h.liveRegistry.get(X)?.character.currentRoom).toBe(ROOM_A)

    await shutdown(h.app, x.ws)
  })
})
