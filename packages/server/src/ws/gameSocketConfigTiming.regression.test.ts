import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { PROTOCOL_VERSION } from 'shared'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import type { SessionLifecyclePort } from './sessionLifecyclePort.js'
import { SEED_CHARACTER_ID } from '../auth/seedSessionAuth.testutil.js'
import {
  buildSeededApp,
  injectAuthedWS,
  waitFor,
  waitForClose,
  waitForMessage,
  createMessageReader,
  enterCommandState,
  DEFAULT_TEST_ORIGIN,
} from './wsTestClient.testutil.js'

/**
 * 게임 소켓이 설정을 읽는 시점을 고정하는 회귀 스펙. 구현 전에 실패하던 테스트가 아니라, 지금 동작을 붙잡아
 * 코드를 옮길 때 읽는 시점이 앞당겨지면 실패하게 하는 테스트다. 각 사례는 읽기 직전 단계까지 진행한 뒤 env를
 * 바꾸고, 바꾼 값이 쓰이는지 본다. 앱을 만들 때 설정을 읽지 않는다는 것은 필수 env 없이 앱을 만드는
 * app.test.ts와 pluginLiveWorld.test.ts가 지킨다.
 */
describe('게임 소켓이 설정을 읽는 시점', () => {
  let savedEnv: NodeJS.ProcessEnv
  let app: FastifyInstance
  let clients: WebSocket[]
  const onSessionEnd = vi.fn<SessionLifecyclePort['onSessionEnd']>()

  beforeEach(() => {
    savedEnv = { ...process.env }
    changeEnv({
      MONGODB_URI: 'mongodb://localhost:27017',
      WS_ALLOWED_ORIGINS: DEFAULT_TEST_ORIGIN,
    })
    clients = []
    app = buildSeededApp({ lifecyclePort: { onSessionEnd } })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    onSessionEnd.mockReset()
    for (const client of clients) client.terminate()
    await app.close()
    process.env = savedEnv
    resetConfigForTests()
  })

  /** env를 바꾸고 캐시를 비워, 다음 getConfig() 호출부터 새 값을 보게 한다. */
  function changeEnv(values: Record<string, string>): void {
    Object.assign(process.env, values)
    resetConfigForTests()
  }

  async function connect(origin = DEFAULT_TEST_ORIGIN): Promise<WebSocket> {
    const ws = await injectAuthedWS(app, { origin })
    clients.push(ws)
    return ws
  }

  it('허용 Origin은 upgrade 요청마다 읽는다', async () => {
    await app.ready()
    await connect()

    changeEnv({ WS_ALLOWED_ORIGINS: 'http://changed.example' })

    await expect(connect()).rejects.toThrow('403')
    const ws = await connect('http://changed.example')
    expect(ws.readyState).toBe(ws.OPEN)
  })

  it('정원 상한은 슬롯을 점유할 때마다 읽는다', async () => {
    await app.ready()
    await connect()

    changeEnv({ WS_MAX_CONNECTIONS: '1' })
    await expect(connect()).rejects.toThrow('503')

    changeEnv({ WS_MAX_CONNECTIONS: '100', WS_MAX_CONNECTIONS_PER_ACCOUNT: '1' })
    await expect(connect()).rejects.toThrow('429')
  })

  it('하트비트 간격과 진행 데드라인은 소켓이 열릴 때마다 읽는다', async () => {
    // preValidation이 끝난 뒤에 바꿔, 게이트에서 읽은 설정을 소켓 핸들러가 이어 쓰지 않는 것까지 본다.
    const opened = [
      { ping: 34_501, deadline: 45_601 },
      { ping: 34_502, deadline: 45_602 },
    ]
    let requests = 0
    app.addHook('preHandler', (_req, _reply, done) => {
      const values = opened[requests]
      requests += 1
      if (values !== undefined) {
        changeEnv({
          WS_HEARTBEAT_PING_INTERVAL_MS: String(values.ping),
          WS_SESSION_DEADLINE_MS: String(values.deadline),
        })
      }
      done()
    })
    await app.ready()
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')

    for (const { ping, deadline } of opened) {
      await connect()
      expect(setIntervalSpy.mock.calls.map(([, ms]) => ms)).toContain(ping)
      expect(setTimeoutSpy.mock.calls.map(([, ms]) => ms)).toContain(deadline)
    }
  })

  it('송신 버퍼 상한은 보낼 때마다 읽는다', async () => {
    await app.ready()
    const ws = await connect()
    await waitForMessage(ws) // system:hello는 기본 상한으로 나간다.

    changeEnv({ WS_MAX_BUFFERED_BYTES: '1' })
    const closed = waitForClose(ws)
    ws.send('{ not json')

    expect(await closed).toBe(1013)
  })

  it('유량 상한은 첫 검사 때 읽고 그 뒤로는 다시 읽지 않는다', async () => {
    await app.ready()
    await connect()
    const [socket, ctx] = [...app.wsConnections.entries()][0] ?? []
    if (socket === undefined || !ctx?.rateLimiter) throw new Error('유량 제한기가 없다')
    const limiter = ctx.rateLimiter

    // 앱의 첫 연결은 비교할 계정 버킷이 없어 열릴 때 상한을 읽지 않는다. 그래서 열린 뒤 바꾼 값이 첫 검사에
    // 쓰이고, 용량 3에서 하나를 써 2가 남는다.
    changeEnv({ WS_MSG_RATE_CAPACITY: '3', WS_MSG_RATE_REFILL_PER_SEC: '1' })
    socket.emit('message', Buffer.from('{ not json'), false)
    expect(limiter.peekConnectionTokens()).toBe(2)

    // 다시 읽는다면 큰 리필 값 때문에 토큰이 용량 3을 넘어 찬다.
    changeEnv({ WS_MSG_RATE_CAPACITY: '1000', WS_MSG_RATE_REFILL_PER_SEC: '1000000000' })
    socket.emit('message', Buffer.from('{ not json'), false)
    expect(limiter.peekConnectionTokens()).toBeLessThan(3)
  })

  it('무입력 제한 시간은 월드에 들어갈 때 읽는다', async () => {
    await app.ready()
    const ws = await connect()
    const reader = createMessageReader(ws)
    await reader.next() // system:hello
    ws.send(JSON.stringify({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION }))
    await reader.next() // session:characterList
    await reader.next() // session:prompt

    changeEnv({ WS_IDLE_TIMEOUT_MS: '40' })
    ws.send(JSON.stringify({ type: 'session:selectCharacter', characterId: SEED_CHARACTER_ID }))

    await waitFor(() => onSessionEnd.mock.calls.length === 1)
    expect(onSessionEnd.mock.calls[0]?.[0].reason).toBe('idleTimeout')
  })

  it('재연결 유예 시간은 연결이 끊길 때 읽는다', async () => {
    await app.ready()
    const ws = await connect()
    await enterCommandState(ws)

    changeEnv({ WS_RECONNECT_GRACE_MS: '40' })
    ws.terminate()

    await waitFor(() => onSessionEnd.mock.calls.length === 1)
    expect(onSessionEnd.mock.calls[0]?.[0].reason).toBe('graceExpired')
  })
})
