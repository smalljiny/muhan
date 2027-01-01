import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Duplex } from 'node:stream'
import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import { createSeededAuthAdapter } from '../auth/seedSessionAuth.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import {
  buildSeededApp,
  DEFAULT_TEST_ORIGIN,
  newAuthedClient,
  readRejectedUpgrade,
  startTestServer,
  waitFor,
  waitForOpen,
} from '../ws/wsTestClient.testutil.js'

describe('게임 소켓 업그레이드의 IP별 제한', () => {
  let savedEnv: NodeJS.ProcessEnv
  let app: FastifyInstance | undefined
  let sockets: WebSocket[]

  beforeEach(() => {
    savedEnv = { ...process.env }
    sockets = []
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_MAX_CONNECTIONS = '100'
    process.env.WS_MAX_CONNECTIONS_PER_ACCOUNT = '5'
    resetConfigForTests()
  })

  afterEach(async () => {
    // 열린 소켓이 남으면 close가 끝나지 않는다. 거부된 소켓의 terminate는 'error'를 내므로 삼킨다.
    for (const socket of sockets) {
      socket.on('error', () => {})
      socket.terminate()
    }
    await app?.close()
    app = undefined
    process.env = savedEnv
    resetConfigForTests()
  })

  /** 요청 하나만 받고 시계가 멈춘 서버를 띄운다. */
  async function startLimited() {
    const sessionAuth = createSeededAuthAdapter()
    const validate = vi.spyOn(sessionAuth, 'validateSessionCookie')
    const server = buildSeededApp({
      sessionAuth,
      logLevel: 'fatal',
      httpRateLimit: { capacity: 1, refillPerSec: 1, now: () => 0 },
    })
    app = server
    const url = await startTestServer(server)
    const connect = (): WebSocket => {
      const ws = newAuthedClient(url)
      sockets.push(ws)
      return ws
    }

    return { server, validate, connect }
  }

  it('한도를 넘은 업그레이드는 쿠키를 보기 전에 429로 끝난다', async () => {
    const { server, validate, connect } = await startLimited()

    await waitForOpen(connect())
    const rejected = await readRejectedUpgrade(connect())

    expect(rejected.status).toBe(429)
    expect(rejected.body).toBe('{"error":"too_many_requests"}')
    expect(rejected.headers['retry-after']).toBe('1')
    // 끊을 연결을 프록시가 다시 쓰지 않게 알린다.
    expect(rejected.headers.connection).toBe('close')
    await waitFor(() => server.wsConnections.size === 1)
    expect(validate).toHaveBeenCalledTimes(1)
  })

  it('막은 업그레이드의 소켓은 상대가 닫지 않아도 서버가 끊고 열린 소켓은 둔다', async () => {
    const { server, connect } = await startLimited()
    const serverSockets: Duplex[] = []
    server.server.on('upgrade', (_request, socket: Duplex) => serverSockets.push(socket))

    await waitForOpen(connect())
    await readRejectedUpgrade(connect())

    await waitFor(() => serverSockets[1]?.destroyed === true)
    expect(serverSockets.map((socket) => socket.destroyed)).toEqual([false, true])
  })
})
