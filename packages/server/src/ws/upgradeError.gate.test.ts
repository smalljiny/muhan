import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import { resetConfigForTests } from '../config/env.js'
import { createSeededAuthAdapter } from '../auth/seedSessionAuth.testutil.js'
import {
  buildSeededApp,
  DEFAULT_TEST_ORIGIN,
  newAuthedClient,
  readRejectedUpgrade,
  startTestServer,
  waitFor,
  waitForOpen,
  waitForUnexpectedResponse,
} from './wsTestClient.testutil.js'

const INTERNAL_MESSAGE = 'connect ECONNREFUSED mongo-internal:27017'
const INTERNAL_CODE = 'E_INTERNAL_ACCOUNT_STORE'

// 세션 인증 포트(계정 쓰기)가 실패하는 upgrade를 실 TCP 서버로 확인한다.
describe('WS upgrade 검사 중 오류', () => {
  let savedEnv: NodeJS.ProcessEnv
  let apps: FastifyInstance[]
  let sockets: WebSocket[]

  beforeEach(() => {
    savedEnv = { ...process.env }
    apps = []
    sockets = []
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_MAX_CONNECTIONS = '100'
    process.env.WS_MAX_CONNECTIONS_PER_ACCOUNT = '1'
    resetConfigForTests()
  })

  afterEach(async () => {
    // 거부된 소켓은 CONNECTING이라 terminate가 'error'를 비동기로 발생시킨다. 리스너로 삼킨다.
    for (const socket of sockets) {
      socket.on('error', () => {})
      socket.terminate()
    }
    await Promise.all(apps.map((app) => app.close()))
    process.env = savedEnv
    resetConfigForTests()
  })

  /** 처음 `failures`번의 쿠키 검증이 내부 문구를 담은 오류로 실패하고 그 뒤로는 정상인 서버를 띄운다. */
  async function startFailingServer(failures: number): Promise<{
    app: FastifyInstance
    connect: () => WebSocket
  }> {
    const sessionAuth = createSeededAuthAdapter()
    const validate = vi.spyOn(sessionAuth, 'validateSessionCookie')
    for (let i = 0; i < failures; i += 1) {
      validate.mockRejectedValueOnce(
        Object.assign(new Error(INTERNAL_MESSAGE), { code: INTERNAL_CODE }),
      )
    }
    const app = buildSeededApp({ sessionAuth })
    apps.push(app)
    const url = await startTestServer(app)
    const connect = (): WebSocket => {
      const ws = newAuthedClient(url)
      sockets.push(ws)
      return ws
    }
    return { app, connect }
  }

  it('500과 고정 본문으로 답하고 본문과 헤더에 내부 문구가 없다', async () => {
    const { connect } = await startFailingServer(1)

    const res = await readRejectedUpgrade(connect())

    expect(res.status).toBe(500)
    expect(res.body).toBe('{"error":"internal_error"}')
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8')
    const headers = JSON.stringify(res.headers)
    for (const secret of [INTERNAL_MESSAGE, 'mongo-internal', INTERNAL_CODE]) {
      expect(res.body).not.toContain(secret)
      expect(headers).not.toContain(secret)
    }
  })

  it('실패한 upgrade는 정원을 차지하지 않아 오류가 그치면 다음 접속이 성공한다', async () => {
    // 계정별 상한이 1이라 실패가 자리를 하나라도 차지했다면 다음 접속이 429가 된다.
    const { app, connect } = await startFailingServer(2)

    expect(await waitForUnexpectedResponse(connect())).toBe(500)
    expect(await waitForUnexpectedResponse(connect())).toBe(500)
    expect(app.wsConnections.size).toBe(0)

    const ws = connect()
    await waitForOpen(ws)
    await waitFor(() => app.wsConnections.size === 1)

    // 상한 1이 실제로 적용된 서버임을 확인한다.
    expect(await waitForUnexpectedResponse(connect())).toBe(429)
  })
})
