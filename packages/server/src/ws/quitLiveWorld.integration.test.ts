import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import { PROTOCOL_VERSION, type Character, type RoomNode, type ServerEvent } from 'shared'
import { buildApp } from '../app.js'
import { resetConfigForTests } from '../config/env.js'
import { InMemorySessionAuthAdapter } from '../auth/inMemorySessionAuthAdapter.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createInstanceIdAllocator } from '../world/spawn.js'
import { makeCreature } from '../world/roomFixtures.testutil.js'
import { registerEnemy } from '../combat/enmity.js'
import type { ConnectionContext } from './connection.js'
import type { LiveWorldWiringBundle } from './liveWorldWiring.js'
import {
  injectAuthedWS,
  createMessageReader,
  waitFor,
  DEFAULT_TEST_ORIGIN,
  type MessageReader,
} from './wsTestClient.testutil.js'

/**
 * 끝(`session:quit`) 소켓 경로 통합 — `buildApp({ liveWorldDeps })` → injectWS → 실제 plugin 경로(바인딩 신원 가드 →
 * dispatch → 송신 → `endSessionOnFarewell` → `resolveDisconnect(binding, 'quit')` → 라이브 수명 어댑터 → teardown)를
 * 지난다(account-environment-commands 스펙 §3.3, D2·D3). 관찰자는 두 번째 계정의 실제 소켓이다.
 *
 * 전투상태 hp 되쓰기: 진입이 문서 hp(42)로 전투상태를 등록한 뒤, 테스트가 라이브 문서 hp만 10으로 바꿔 둔다.
 * 종결 마킹 문서의 hp가 42면 전투상태에서 되쓴 것이다(라이브 수명 어댑터 경로 보존).
 */

const COOKIE_A = 'quit-cookie-a'
const COOKIE_B = 'quit-cookie-b'
const ACCOUNT_A = 'quit-account-a'
const ACCOUNT_B = 'quit-account-b'
const A = 'quit-char-a'
const B = 'quit-char-b'
const ROOM = 1
/** 진입 문서·전투상태 hp. */
const COMBAT_HP = 42
/** 진입 뒤 라이브 문서에만 덮어쓰는 hp — 전투상태 hp와 달라야 되쓰기를 구별한다. */
const DOC_HP = 10

function makeCharacter(id: string, name: string, accountId: string): Character {
  return {
    _id: id,
    name,
    class: 4,
    race: 1,
    stats: [16, 18, 12, 10, 14],
    gold: 100,
    currentRoom: ROOM,
    hpCurrent: COMBAT_HP,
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

interface Harness {
  app: FastifyInstance
  room: RoomNode
  markDirty: ReturnType<typeof vi.fn>
  liveRegistry: ReturnType<typeof createLiveCharacterRegistry>
}

/** 두 계정·두 캐릭터가 같은 방에서 시작하는 라이브 월드 앱. 시계는 0 고정(전투상태 nextAttackAt 초기값과 같다). */
function buildHarness(): Harness {
  const room: RoomNode = {
    roomId: ROOM,
    name: '방-1',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
  const store = new Map<string, Character>([
    [A, makeCharacter(A, '가람', ACCOUNT_A)],
    [B, makeCharacter(B, '나래', ACCOUNT_B)],
  ])
  const liveRegistry = createLiveCharacterRegistry()
  const markDirty = vi.fn()
  const bundle: LiveWorldWiringBundle = {
    worldGraph: new Map([[ROOM, room]]),
    liveRegistry,
    characterRepo: {
      findById: (id) => Promise.resolve(store.get(id) ?? null),
      hydrateInventory: () => Promise.resolve([]),
    },
    spawnTemplates: new Map(),
    alloc: createInstanceIdAllocator(),
    markDirty,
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
    cookieToAccount: { [COOKIE_A]: ACCOUNT_A, [COOKIE_B]: ACCOUNT_B },
    characters: {
      [ACCOUNT_A]: [{ characterId: A, name: '가람', class: 4, race: 1, level: 7 }],
      [ACCOUNT_B]: [{ characterId: B, name: '나래', class: 4, race: 1, level: 7 }],
    },
  })
  return { app: buildApp({ sessionAuth, liveWorldDeps: bundle }), room, markDirty, liveRegistry }
}

interface Entered {
  ws: WebSocket
  reader: MessageReader
  entered: ServerEvent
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
  const entered = await reader.next() // session:entered | session:resumed
  await reader.next() // world:room
  await reader.next() // inventory:snapshot{reason:'entry'}
  await reader.next() // character:spells
  await reader.next() // character:stats
  return { ws, reader, entered }
}

/** 서버측 연결 컨텍스트와 소켓을 바인딩에서 역참조한다(teardown 전에 캡처해야 한다). */
function serverSide(app: FastifyInstance, characterId: string) {
  const ctx = app.wsSessionRegistry.get(characterId)?.connection as ConnectionContext
  const sock = [...app.wsConnections.entries()].find(([, c]) => c === ctx)?.[0] as WebSocket
  return { ctx, sock }
}

/** 클라이언트 소켓의 수신 프레임 type과 close를 도착 순서대로 기록한다. */
function recordArrivals(ws: WebSocket): string[] {
  const log: string[] = []
  ws.on('message', (data: unknown) => {
    log.push((JSON.parse(String(data)) as ServerEvent).type)
  })
  ws.on('close', () => log.push('close'))
  return log
}

/** subject의 `world:presence{exited}`가 올 때까지 프레임을 모은다. */
async function collectUntilExited(reader: MessageReader, subject: string): Promise<ServerEvent[]> {
  const frames: ServerEvent[] = []
  for (;;) {
    const frame = await reader.next()
    frames.push(frame)
    if (
      frame.type === 'world:presence' &&
      frame.subject.characterId === subject &&
      frame.change.change === 'exited'
    ) {
      return frames
    }
  }
}

async function shutdown(app: FastifyInstance, ...sockets: WebSocket[]): Promise<void> {
  for (const ws of sockets) ws.terminate()
  app.wsShutdown.markShuttingDown()
  app.wsShutdown.converge()
  await app.close()
}

describe('session:quit 소켓 경로', () => {
  let savedEnv: NodeJS.ProcessEnv

  beforeEach(() => {
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    // 잔여 세션의 실 grace 타이머가 스위트를 붙잡지 않게 넉넉히 잡고, 정리는 converge가 맡는다.
    process.env.WS_RECONNECT_GRACE_MS = '60000'
    resetConfigForTests()
  })

  afterEach(() => {
    process.env = savedEnv
    resetConfigForTests()
  })

  it('통과하면 작별 뒤 소켓이 닫히고 grace 없이 종결되며 전투상태 hp를 실어 마킹한다', async () => {
    const h = buildHarness()
    await h.app.ready()
    const a = await enter(h.app, COOKIE_A, A)
    const b = await enter(h.app, COOKIE_B, B)
    const live = h.liveRegistry.get(A)
    if (live === undefined) throw new Error('A 라이브 엔트리 없음')
    h.liveRegistry.register({ ...live, character: { ...live.character, hpCurrent: DOC_HP } })
    const { ctx, sock } = serverSide(h.app, A)
    const arrivals = recordArrivals(a.ws)
    h.markDirty.mockClear()

    a.ws.send(JSON.stringify({ type: 'session:quit', id: 'q1' }))
    const observed = await collectUntilExited(b.reader, A)
    await waitFor(() => arrivals.includes('close'))
    // 서버측 'close' 리스너까지 돈 뒤에도 link-dead 바인딩이 생기지 않는다(grace 미진입, D3).
    // injectWS 메모리 스트림은 close 핸드셰이크 완료를 서버 소켓에 전달하지 않아 서버 'close'가 ws closeTimeout(30초)
    // 뒤에야 난다. 서버 소켓을 terminate해 transport 종료를 앞당긴다 — `gameSocket.ts`의 'close' 리스너(handleClose)는 그대로 돈다.
    sock.terminate()
    await waitFor(() => ctx.closed)

    // farewell 선도착 — 작별이 마지막 프레임이고 close가 그 뒤다(injectWS 하네스).
    expect(arrivals).toEqual(['session:farewell', 'close'])
    expect(h.app.wsSessionRegistry.get(A)).toBeUndefined()
    expect(h.room.occupants.has(A)).toBe(false)
    expect(h.room.occupants.has(B)).toBe(true)
    expect(h.markDirty).toHaveBeenCalledWith(
      'characters',
      A,
      expect.objectContaining({ _id: A, hpCurrent: COMBAT_HP }),
    )
    // 관찰자 B는 A의 퇴장(exited)을 정확히 1건 받는다.
    const exited = observed.filter(
      (f) => f.type === 'world:presence' && f.subject.characterId === A,
    )
    expect(exited).toHaveLength(1)
    expect(exited[0]).toMatchObject({ change: { change: 'exited' } })

    // 재진입은 새 진입이다(session:resumed 아님).
    const again = await enter(h.app, COOKIE_A, A)
    expect(again.entered.type).toBe('session:entered')
    expect(h.room.occupants.has(A)).toBe(true)

    await shutdown(h.app, again.ws, b.ws)
  })

  it('방 몬스터와 싸우는 중이고 대기가 남았으면 거부하고 소켓·바인딩을 유지한다', async () => {
    const h = buildHarness()
    const orc = makeCreature(`${ROOM}:c0`, '오크')
    h.room.creatures.push(orc)
    await h.app.ready()
    const a = await enter(h.app, COOKIE_A, A)
    // 진입 전투상태 nextAttackAt = 0 = now → 20초를 기다려야 한다.
    registerEnemy(orc, A)
    const binding = h.app.wsSessionRegistry.get(A)

    a.ws.send(JSON.stringify({ type: 'session:quit', id: 'q2' }))
    const reply = await a.reader.next()

    expect(reply).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '20초동안 기다리세요.',
      correlationId: 'q2',
    })
    expect(a.ws.readyState).toBe(a.ws.OPEN)
    expect(h.app.wsSessionRegistry.get(A)).toBe(binding)
    expect(binding?.link).toBe('live')
    expect(h.room.occupants.has(A)).toBe(true)

    await shutdown(h.app, a.ws)
  })

  it('밀려난 옛 소켓의 session:quit은 새 바인딩을 끝내지 못한다', async () => {
    const h = buildHarness()
    await h.app.ready()
    await enter(h.app, COOKIE_A, A)
    const old = serverSide(h.app, A)
    expect(old.sock).toBeDefined()

    const fresh = await enter(h.app, COOKIE_A, A)
    const bindingNew = h.app.wsSessionRegistry.get(A)
    expect(bindingNew?.connection).not.toBe(old.ctx)
    // 창 고정 — 'close' 이벤트 전이라 closed 절이 아니라 신원 절이 막아야 한다(pluginLiveWorld.test.ts 방식).
    expect(old.ctx.closed).toBe(false)
    const arrivals = recordArrivals(fresh.ws)

    old.sock.emit('message', Buffer.from(JSON.stringify({ type: 'session:quit', id: 'evicted' })))
    await old.ctx.frameTail

    expect(h.app.wsSessionRegistry.get(A)).toBe(bindingNew)
    expect(bindingNew?.link).toBe('live')
    expect(h.room.occupants.has(A)).toBe(true)
    expect(fresh.ws.readyState).toBe(fresh.ws.OPEN)
    expect(arrivals).not.toContain('session:farewell')

    await shutdown(h.app, fresh.ws)
  })
})
