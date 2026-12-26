import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { PROTOCOL_VERSION } from 'shared'
import type { WebSocket } from 'ws'
import {
  createSeededAuthAdapter,
  SEED_ACCOUNT_ID,
  SEED_CHARACTER_ID,
} from '../auth/seedSessionAuth.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { CREATE, DELETE as DELETE_FIRST } from './fsm/characterRequests.testutil.js'
import { shutdownApp } from './multiAccountLiveWorld.testutil.js'
import { makeGate } from './reconnectRevert.testutil.js'
import {
  buildSeededApp,
  createMessageReader,
  DEFAULT_TEST_ORIGIN,
  enterCommandState,
  injectAuthedWS,
  newAuthedClient,
  startTestServer,
  waitForClose,
  waitForOpen,
  type MessageReader,
} from './wsTestClient.testutil.js'

/** 만들기와 삭제 명령, 두 진행 제한을 실제 소켓으로 본다. */

const DELETE = { ...DELETE_FIRST, characterId: SEED_CHARACTER_ID }

let app: FastifyInstance
let ws: WebSocket
let auth: ReturnType<typeof createSeededAuthAdapter>

beforeEach(() => {
  vi.stubEnv('MONGODB_URI', 'mongodb://localhost:27017')
  vi.stubEnv('WS_ALLOWED_ORIGINS', DEFAULT_TEST_ORIGIN)
  resetConfigForTests()
  auth = createSeededAuthAdapter()
  app = buildSeededApp({ sessionAuth: auth })
})

afterEach(async () => {
  vi.useRealTimers()
  await shutdownApp(app, [ws])
  vi.unstubAllEnvs()
  resetConfigForTests()
})

const send = (frame: object): void => ws.send(JSON.stringify(frame))

async function openSocket(): Promise<MessageReader> {
  await app.ready()
  ws = await injectAuthedWS(app)
  return readHello(createMessageReader(ws))
}

async function readHello(reader: MessageReader): Promise<MessageReader> {
  expect(await reader.next()).toMatchObject({ type: 'system:hello' })
  return reader
}

async function openSelect(open = openSocket): Promise<MessageReader> {
  const reader = await open()
  send({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION })
  expect(await reader.next()).toMatchObject({ type: 'session:characterList' })
  expect(await reader.next()).toMatchObject({ type: 'session:prompt' })
  return reader
}

describe('만들기 명령의 범위', () => {
  it.each([
    ['name', ''],
    ['name', 'x'.repeat(257)],
    ['gender', 0],
    ['gender', 3],
    ['class', 0],
    ['class', 9],
    ['race', 0],
    ['race', 9],
    ['weapon', 0],
    ['weapon', 6],
    ['alignment', 0],
    ['alignment', 3],
    ['stats', [2, 10, 12, 10, 10]],
    ['stats', [19, 3, 3, 3, 3]],
    ['stats', [13, 10, 12, 10, 10]],
  ])('%s이(가) %j이면 bad_payload이고 만들지 않는다', async (field, value) => {
    const create = vi.spyOn(auth, 'createCharacter')
    const reader = await openSelect()

    send({ ...CREATE, [field]: value })

    expect(await reader.next()).toMatchObject({
      type: 'error',
      code: 'bad_payload',
      correlationId: 'c1',
    })
    expect(create).not.toHaveBeenCalled()

    // 같은 연결에서 고쳐 보내면 만든다.
    send(CREATE)
    expect(await reader.next()).toMatchObject({ type: 'session:entered' })
    expect(create).toHaveBeenCalledTimes(1)
  })
})

it.each([
  ['createCharacter', CREATE],
  ['deleteCharacter', DELETE],
] as const)(
  '%s가 예상하지 못한 오류로 끝나도 internal에 요청의 id가 있다',
  async (method, frame) => {
    vi.spyOn(auth, method).mockRejectedValueOnce(new Error('DB 장애'))
    const reader = await openSelect()

    send(frame)

    expect(await reader.next()).toMatchObject({
      type: 'error',
      code: 'internal',
      correlationId: frame.id,
    })
  },
)

describe('게임에 들어간 뒤', () => {
  it.each([CREATE, DELETE])('$type은 거부되고 캐릭터가 그대로다', async (frame) => {
    const create = vi.spyOn(auth, 'createCharacter')
    const remove = vi.spyOn(auth, 'deleteCharacter')
    const before = await auth.listCharacters(SEED_ACCOUNT_ID)
    await app.ready()
    ws = await injectAuthedWS(app)
    const reader = await enterCommandState(ws)

    send(frame)

    expect(await reader.next()).toMatchObject({ type: 'error', code: 'unknown_type' })
    expect(create).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
    expect(await auth.listCharacters(SEED_ACCOUNT_ID)).toEqual(before)
  })
})

describe('진행 제한', () => {
  const SESSION_MS = 1_000
  const ENTRY_MS = 5_000
  let url: string

  beforeEach(async () => {
    vi.stubEnv('WS_SESSION_DEADLINE_MS', String(SESSION_MS))
    vi.stubEnv('WS_ENTRY_DEADLINE_MS', String(ENTRY_MS))
    resetConfigForTests()
    url = await startTestServer(app)
    // 소켓은 진짜로 두고 제한 시간만 손으로 흘린다.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  // injectWS의 클라이언트는 닫기를 마치는 데에도 타이머를 써서, 닫힘은 TCP로 본다.
  async function openTcp(): Promise<MessageReader> {
    ws = newAuthedClient(url)
    const reader = createMessageReader(ws)
    await waitForOpen(ws)
    return readHello(reader)
  }

  /** 제한을 다시 재지 않는 프레임을 주고받아 아직 열려 있는지 본다. */
  async function expectOpen(reader: MessageReader): Promise<void> {
    ws.send('{ not json')
    expect(await reader.next()).toMatchObject({ type: 'error', code: 'bad_payload' })
  }

  async function expectClosedAfter(ms: number): Promise<void> {
    const closed = waitForClose(ws, 60_000)
    vi.advanceTimersByTime(ms)
    // 1005는 서버가 코드 없이 정상 종료했다는 뜻이다.
    expect(await closed).toBe(1005)
  }

  it('협상 전의 연결은 WS_SESSION_DEADLINE_MS에 닫힌다', async () => {
    const reader = await openTcp()

    vi.advanceTimersByTime(SESSION_MS - 1)
    await expectOpen(reader)
    await expectClosedAfter(1)
  })

  it('선택 상태의 연결은 WS_ENTRY_DEADLINE_MS에 닫힌다', async () => {
    const reader = await openSelect(openTcp)

    vi.advanceTimersByTime(ENTRY_MS - 1)
    await expectOpen(reader)
    await expectClosedAfter(1)
  })

  it.each([
    ['만들기', { ...CREATE, name: ' ' }, 'session:nameRejected'],
    ['삭제', DELETE, 'session:characterList'],
  ])('%s의 응답이 제한을 다시 잰다', async (_label, frame, answer) => {
    const reader = await openSelect(openTcp)
    vi.advanceTimersByTime(ENTRY_MS - 1)

    send(frame)
    expect(await reader.next()).toMatchObject({ type: answer })

    vi.advanceTimersByTime(ENTRY_MS - 1)
    await expectOpen(reader)
    await expectClosedAfter(1)
  })

  it('형식이 어긋난 명령은 제한을 다시 재지 않는다', async () => {
    const reader = await openSelect(openTcp)
    vi.advanceTimersByTime(ENTRY_MS - 1)

    send({ ...CREATE, class: 9 })
    expect(await reader.next()).toMatchObject({ type: 'error', code: 'bad_payload' })

    await expectClosedAfter(1)
  })

  it('첫 목록을 읽지 못하면 협상 때의 제한에 닫힌다', async () => {
    vi.spyOn(auth, 'listCharacters').mockRejectedValueOnce(new Error('DB 장애'))
    const reader = await openTcp()

    send({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION })
    expect(await reader.next()).toMatchObject({ type: 'error', code: 'internal' })

    await expectClosedAfter(SESSION_MS)
  })

  it('닫힌 뒤에 처리한 프레임은 제한을 걸지 않는다', async () => {
    const gate = makeGate()
    const list = vi.spyOn(auth, 'listCharacters').mockImplementationOnce(async () => {
      await gate.promise
      return []
    })
    // 연결할 때 타이머 함수를 잡아 두므로 그 전에 엿본다.
    const timers = vi.spyOn(globalThis, 'setTimeout')
    await openTcp()
    const tick = () => new Promise((resolve) => setImmediate(resolve))

    send({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION })
    send({ ...CREATE, name: ' ' })
    ws.close()
    while (app.websocketServer.clients.size > 0) await tick()
    expect(list).toHaveBeenCalledTimes(1)
    timers.mockClear()
    gate.open()
    for (let i = 0; i < 10; i += 1) await tick()

    expect(timers.mock.calls.filter(([, ms]) => ms === ENTRY_MS)).toEqual([])
  })
})
