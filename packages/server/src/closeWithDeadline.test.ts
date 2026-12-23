import { connect as connectTcp, type Socket } from 'node:net'
import { Duplex } from 'node:stream'
import fastifyWebsocket from '@fastify/websocket'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import {
  APP_CLOSE_TIMEOUT_MS,
  closeWithDeadline,
  trackUpgradeSockets,
} from './closeWithDeadline.js'
import { startTestServer, waitFor, waitForClose, waitForOpen } from './ws/wsTestClient.testutil.js'

/** 제한 시간이 있는 앱 닫기(shutdown-cuts-stuck-connections 스펙 §3.1). 실제 포트에 원시 TCP로 붙는다. */

/** 끊는 사례의 제한 시간. */
const SHORT_MS = 200
/** 끊지 않는 사례의 제한 시간. 이만큼 기다리면 테스트가 실패한다. */
const LONG_MS = 60_000
/** 닫기가 끝나야 하는 넉넉한 상한. */
const SETTLE_MS = 5_000
const TEST_TIMEOUT_MS = 15_000

/** 원시 TCP 상대. 받은 것을 읽기만 하고 답하지 않는다. */
interface Peer {
  readonly socket: Socket
  received(): string
  closed(): boolean
}

let app: FastifyInstance
let upgradeSockets: ReadonlySet<Duplex>
let serverSockets: Socket[]
let peers: Socket[]
let clients: WebSocket[]
let pendingAuth: number
let url: string
const logger = { warn: vi.fn(), error: vi.fn() }

beforeEach(async () => {
  serverSockets = []
  peers = []
  clients = []
  pendingAuth = 0
  app = Fastify()
  upgradeSockets = trackUpgradeSockets(app)
  await app.register(fastifyWebsocket)
  app.get('/ws', { websocket: true }, () => {})
  app.get(
    '/ws-pending',
    {
      websocket: true,
      preValidation: () => {
        pendingAuth += 1
        return new Promise<void>(() => {})
      },
    },
    () => {},
  )
  app.post('/body', () => 'ok')
  app.server.on('connection', (socket: Socket) => serverSockets.push(socket))
  url = await startTestServer(app, '/ws')
})

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  logger.warn.mockReset()
  logger.error.mockReset()
  for (const client of clients) client.terminate()
  // 인증을 기다리는 소켓은 상대가 끊어도 서버가 모르므로 양쪽을 모두 끊는다.
  for (const socket of [...peers, ...serverSockets]) socket.destroy()
  await app.close()
})

/** 접속해 `text`를 보내고 서버가 그것을 모두 받을 때까지 기다린다. */
async function openPeer(text = ''): Promise<Peer> {
  const index = serverSockets.length
  const socket = connectTcp(Number(new URL(url).port), '127.0.0.1')
  peers.push(socket)
  let received = ''
  socket.on('data', (chunk: Buffer) => (received += chunk.toString('latin1')))
  socket.on('error', () => {})
  if (text !== '') socket.write(text)
  await waitFor(() => (serverSockets[index]?.bytesRead ?? -1) >= Buffer.byteLength(text))
  return { socket, received: () => received, closed: () => socket.closed }
}

function upgradeRequest(path: string): string {
  return [
    `GET ${path} HTTP/1.1`,
    'Host: localhost',
    'Connection: Upgrade',
    'Upgrade: websocket',
    'Sec-WebSocket-Version: 13',
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
    '',
    '',
  ].join('\r\n')
}

/** 닫기 프레임에 답하지 않는 웹소켓. */
async function openStuckWebSocket(): Promise<Peer> {
  const peer = await openPeer(upgradeRequest('/ws'))
  await waitFor(() => peer.received().startsWith('HTTP/1.1 101'))
  return peer
}

/** 인증이 끝나지 않는 업그레이드. */
async function openPendingUpgrade(): Promise<Peer> {
  const before = pendingAuth
  const peer = await openPeer(upgradeRequest('/ws-pending'))
  await waitFor(() => pendingAuth > before)
  return peer
}

const openIdle = () => openPeer()
const openPartialHead = () => openPeer('GET /body HTTP/1.1\r\nHost: loc')
const openPartialBody = () =>
  openPeer('POST /body HTTP/1.1\r\nHost: localhost\r\nContent-Length: 100\r\n\r\nabc')

/** 닫기를 시작하고, 상한 안에 끝났는지를 돌려준다. */
async function closesInTime(timeoutMs: number, sockets = upgradeSockets): Promise<boolean> {
  return settlesInTime(closeWithDeadline(app, { timeoutMs, logger, upgradeSockets: sockets }))
}

async function settlesInTime(closing: Promise<void>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), SETTLE_MS)
  })
  try {
    return await Promise.race([closing.then(() => true), late])
  } finally {
    clearTimeout(timer)
  }
}

function expectWarnedOnce(websockets: number, timeoutMs = SHORT_MS): void {
  expect(logger.warn).toHaveBeenCalledExactlyOnceWith({ timeoutMs, websockets }, expect.any(String))
}

it('종료의 제한 시간은 2초다', () => {
  expect(APP_CLOSE_TIMEOUT_MS).toBe(2_000)
})

describe('제한 시간 안에 닫히지 않는 연결', { timeout: TEST_TIMEOUT_MS }, () => {
  it.each([
    ['닫기에 답하지 않는 웹소켓', openStuckWebSocket, 1],
    ['인증을 기다리는 업그레이드', openPendingUpgrade, 0],
    ['아무것도 보내지 않은 연결', openIdle, 0],
    ['요청 머리를 보내다 만 연결', openPartialHead, 0],
    ['본문을 보내다 만 연결', openPartialBody, 0],
  ] as const)('%s: 끊고 경고를 한 번 남긴다', async (_, open, websockets) => {
    const peer = await open()

    expect(await closesInTime(SHORT_MS)).toBe(true)

    await waitFor(peer.closed)
    expectWarnedOnce(websockets)
  })

  it('모두 함께 있어도 끊고 경고는 한 번이다', async () => {
    const stuck = [
      await openStuckWebSocket(),
      await openStuckWebSocket(),
      await openPendingUpgrade(),
      await openIdle(),
      await openPartialHead(),
      await openPartialBody(),
    ]

    expect(await closesInTime(SHORT_MS)).toBe(true)

    await waitFor(() => stuck.every((peer) => peer.closed()))
    expectWarnedOnce(2)
  })

  it('함께 있던 정상 웹소켓은 닫기 코드를 받고 끊은 수에 들지 않는다', async () => {
    // 정상 상대가 부하 속에서도 닫기 왕복을 마칠 시간을 준다.
    const timeoutMs = 1_000
    await openStuckWebSocket()
    const client = await openClient()
    const code = waitForClose(client, SETTLE_MS)

    expect(await closesInTime(timeoutMs)).toBe(true)

    expect(await code).not.toBe(1006)
    expectWarnedOnce(1, timeoutMs)
  })
})

async function openClient(): Promise<WebSocket> {
  const client = new WebSocket(url)
  clients.push(client)
  await waitForOpen(client)
  return client
}

describe('제때 닫히는 연결', { timeout: TEST_TIMEOUT_MS }, () => {
  it('남은 연결이 없으면 제한 시간을 기다리지 않는다', async () => {
    expect(await closesInTime(LONG_MS)).toBe(true)
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('닫기에 답하는 웹소켓은 닫기 코드를 받고 경고가 없다', async () => {
    const client = await openClient()
    const code = waitForClose(client, SETTLE_MS)

    expect(await closesInTime(LONG_MS)).toBe(true)

    expect(await code).not.toBe(1006)
    expect(logger.warn).not.toHaveBeenCalled()
  })
})

describe('오류 격리', { timeout: TEST_TIMEOUT_MS }, () => {
  const fail = () => {
    throw new Error('끊기 실패')
  }

  it('한 웹소켓을 끊다 던져도 나머지를 끊는다', async () => {
    const stuck = [await openStuckWebSocket(), await openStuckWebSocket()]
    const [first, second] = [...app.websocketServer.clients]
    if (first === undefined || second === undefined) throw new Error('웹소켓이 둘이 아니다')
    const broken = vi.spyOn(first, 'terminate').mockImplementation(fail)
    const terminate = vi.spyOn(second, 'terminate')

    expect(await closesInTime(SHORT_MS)).toBe(true)

    expect(broken).toHaveBeenCalledTimes(1)
    expect(terminate).toHaveBeenCalledTimes(1)
    await waitFor(() => stuck.every((peer) => peer.closed()))
    expectWarnedOnce(2)
  })

  it('한 업그레이드 소켓을 끊다 던져도 나머지와 HTTP 연결을 끊는다', async () => {
    const stuck = [await openPendingUpgrade(), await openIdle()]
    const broken = new Duplex({ read() {} })
    const destroy = vi.spyOn(broken, 'destroy').mockImplementation(fail)

    expect(await closesInTime(SHORT_MS, new Set([broken, ...upgradeSockets]))).toBe(true)

    expect(destroy).toHaveBeenCalledTimes(1)
    await waitFor(() => stuck.every((peer) => peer.closed()))
    expectWarnedOnce(0)
  })

  it('HTTP 연결을 끊다 던져도 경고를 남기고 닫기가 끝난다', async () => {
    await openStuckWebSocket()
    const closeAll = vi.spyOn(app.server, 'closeAllConnections').mockImplementation(fail)

    expect(await closesInTime(SHORT_MS)).toBe(true)

    expect(closeAll).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      { err: expect.any(Error) as Error, step: 'http' },
      expect.any(String),
    )
    expectWarnedOnce(1)
  })

  it('웹소켓 목록을 읽다 던져도 나머지를 끊고 경고를 남긴다', async () => {
    const stuck = [await openPendingUpgrade(), await openIdle()]
    const timeoutMs = 1_000
    const closing = closesInTime(timeoutMs)
    // 플러그인도 닫기를 시작할 때 이 목록을 읽으므로 그 뒤에 심는다.
    await waitFor(() => !app.server.listening)
    vi.spyOn(app.websocketServer, 'clients', 'get').mockImplementation(fail)

    expect(await closing).toBe(true)

    await waitFor(() => stuck.every((peer) => peer.closed()))
    expect(logger.error).toHaveBeenCalledTimes(1)
    expectWarnedOnce(0, timeoutMs)
  })

  it('경고가 던져도 닫기가 끝난다', async () => {
    await openStuckWebSocket()
    logger.warn.mockImplementation(fail)

    expect(await closesInTime(SHORT_MS)).toBe(true)

    expect(logger.warn).toHaveBeenCalledTimes(1)
  })

  it('앱 닫기가 거부하면 같은 오류를 전달하고 타이머를 남기지 않는다', async () => {
    const error = new Error('닫기 실패')
    const broken = Fastify()
    broken.addHook('onClose', () => Promise.reject(error))
    await broken.ready()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    const closing = closeWithDeadline(broken, { timeoutMs: SHORT_MS, logger, upgradeSockets })
    expect(vi.getTimerCount()).toBe(1)

    await expect(closing).rejects.toBe(error)
    expect(vi.getTimerCount()).toBe(0)
    expect(logger.warn).not.toHaveBeenCalled()
  })
})

describe('trackUpgradeSockets', { timeout: TEST_TIMEOUT_MS }, () => {
  it('업그레이드 소켓을 닫힐 때까지 담고 다른 연결은 담지 않는다', async () => {
    await openIdle()
    expect(upgradeSockets.size).toBe(0)
    const client = await openClient()
    expect(upgradeSockets.size).toBe(1)

    client.close()

    await waitFor(() => upgradeSockets.size === 0)
  })

  it('닫는 동안 온 업그레이드 요청을 붙잡지 않고 503으로 답하게 둔다', async () => {
    const late = await openIdle()
    const stuck = await openStuckWebSocket()
    const closing = closeWithDeadline(app, { timeoutMs: LONG_MS, logger, upgradeSockets })
    await waitFor(() => !app.server.listening)

    late.socket.write(upgradeRequest('/ws'))
    await waitFor(() => late.received() !== '', SETTLE_MS)

    expect(late.received()).toMatch(/^HTTP\/1\.1 503/)
    expect(upgradeSockets.size).toBe(1)
    stuck.socket.destroy()
    expect(await settlesInTime(closing)).toBe(true)
  })
})
