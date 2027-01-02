import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { WebSocket } from 'ws'
import { getConfig, resetConfigForTests } from '../config/env.js'
import { cleanupConnection, type ConnectionContext } from './connection.js'
import type { RateVerdict } from './messageRateLimiter.js'
import {
  buildSeededApp,
  injectAuthedWS,
  newAuthedClient,
  startTestServer,
  waitFor,
  waitForOpen,
  enterCommandState,
  DEFAULT_TEST_ORIGIN,
} from './wsTestClient.testutil.js'

/**
 * 게임 소켓 연결의 처리 순서를 고정하는 회귀 스펙. 구현 전에 실패하던 테스트가 아니라, 지금 동작을 붙잡아
 * 코드를 옮길 때 순서가 바뀌면 실패하게 하는 테스트다. 순서가 어긋나도 평소 왕복에서는 티가 나지 않으므로
 * 부른 차례를 직접 본다.
 *
 * 파일 위치에 매이지 않도록 app이 노출하는 표면(app.ws* 데코레이션, 요청 데코레이션, 소켓과 ctx)과 전역 타이머,
 * 설정 객체만 관찰한다.
 */

// 하트비트와 데드라인 타이머를 다른 타이머와 구별하려고 겹치지 않을 값을 쓴다.
const PING_INTERVAL_MS = 34_567
const DEADLINE_MS = 45_678

/** 차례를 비교할 수 있는 spy. vitest가 모든 mock 호출에 매기는 통합 번호를 쓴다. */
interface OrderedSpy {
  readonly mock: { readonly invocationCallOrder: number[] }
}

function firstCallOrder(label: string, spy: OrderedSpy): number {
  const order = spy.mock.invocationCallOrder[0]
  if (order === undefined) throw new Error(`${label}이(가) 불리지 않았다`)
  return order
}

/** 이름 붙인 spy들을 처음 불린 차례로 늘어놓는다. 불리지 않은 것이 있으면 실패한다. */
function namesInCallOrder(spies: Record<string, OrderedSpy>): string[] {
  return Object.entries(spies)
    .map(([label, spy]) => ({ label, order: firstCallOrder(label, spy) }))
    .sort((left, right) => left.order - right.order)
    .map(({ label }) => label)
}

describe('게임 소켓 연결의 처리 순서', () => {
  let savedEnv: NodeJS.ProcessEnv
  let app: FastifyInstance
  let clients: WebSocket[]

  beforeEach(() => {
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    process.env.WS_HEARTBEAT_PING_INTERVAL_MS = String(PING_INTERVAL_MS)
    process.env.WS_SESSION_DEADLINE_MS = String(DEADLINE_MS)
    resetConfigForTests()
    clients = []
    app = buildSeededApp()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    for (const client of clients) client.terminate()
    await app.close()
    process.env = savedEnv
    resetConfigForTests()
  })

  async function connect(): Promise<WebSocket> {
    const ws = await injectAuthedWS(app)
    clients.push(ws)
    return ws
  }

  function onlyConnection(): [WebSocket, ConnectionContext] {
    const entry = [...app.wsConnections.entries()][0]
    if (entry === undefined) throw new Error('열린 연결이 없다')
    return entry
  }

  it('정원을 점유한 동기 구간 안에서 반납을 연결하고 이어서 소켓이 파괴됐는지 확인한다', async () => {
    // 정원 상한은 reserve만 읽는다. 읽는 순간 마이크로태스크를 예약하면, 그 뒤 구간에 await가 하나라도 있을 때
    // 이 마이크로태스크가 나머지보다 먼저 돌아 아직 끝나지 않은 상태를 본다.
    let request: FastifyRequest | undefined
    app.addHook('onRequest', (req, _reply, done) => {
      request = req
      done()
    })

    let connectedAtDestroyedCheck: boolean | undefined
    let connectedAtSyncEnd: boolean | undefined
    const isReleaseConnected = (req: FastifyRequest): boolean =>
      req.releaseQuota !== null && req.raw.socket.listeners('close').includes(req.releaseQuota)

    const config = getConfig()
    const maxPerAccount = config.WS_MAX_CONNECTIONS_PER_ACCOUNT
    Object.defineProperty(config, 'WS_MAX_CONNECTIONS_PER_ACCOUNT', {
      get: () => {
        const req = request
        if (req === undefined) throw new Error('요청보다 먼저 정원 상한을 읽었다')
        const rawSocket = req.raw.socket
        Object.defineProperty(rawSocket, 'destroyed', {
          configurable: true,
          get: () => {
            connectedAtDestroyedCheck = isReleaseConnected(req)
            return false
          },
        })
        queueMicrotask(() => {
          connectedAtSyncEnd = isReleaseConnected(req)
          Reflect.deleteProperty(rawSocket, 'destroyed')
        })
        return maxPerAccount
      },
    })

    // injectWS의 요청에는 raw 소켓이 없으므로 실 TCP로 연결한다.
    const client = newAuthedClient(await startTestServer(app))
    clients.push(client)
    await waitForOpen(client)

    expect({ connectedAtDestroyedCheck, connectedAtSyncEnd }).toEqual({
      connectedAtDestroyedCheck: true,
      connectedAtSyncEnd: true,
    })
  })

  it('소켓이 열리면 정해진 차례로 등록하고 연결한다', async () => {
    let releaseQuota: (() => void) | null = null
    app.addHook('preHandler', (req, _reply, done) => {
      releaseQuota = req.releaseQuota
      done()
    })
    await app.ready()

    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    const setImmediateSpy = vi.spyOn(globalThis, 'setImmediate')
    const createLimiter = vi.spyOn(app.wsMessageRateLimiter, 'createConnection')

    // 컨텍스트를 등록하는 순간 서버 소켓을 얻어 그 뒤에 붙는 리스너를 본다. 소켓 핸들러는 동기라, 여기서 예약한
    // 마이크로태스크가 핸들러의 끝이다.
    const registered = vi.fn()
    const handlerEnd = vi.fn()
    let listenerCalls: Array<{ label: string; order: number }> = []
    const connections = app.wsConnections
    vi.spyOn(connections, 'set').mockImplementation((socket, ctx) => {
      registered()
      const onSpy = vi.spyOn(socket, 'on')
      queueMicrotask(() => {
        handlerEnd()
        listenerCalls = onSpy.mock.calls.map(([event, listener], i) => ({
          label: listener === releaseQuota ? '정원 반납 연결' : `on ${String(event)}`,
          order: onSpy.mock.invocationCallOrder[i] ?? 0,
        }))
        onSpy.mockRestore()
      })
      return Map.prototype.set.call(connections, socket, ctx) as typeof connections
    })

    await connect()
    await waitFor(() => handlerEnd.mock.calls.length === 1)

    const start = firstCallOrder('컨텍스트 등록', registered)
    const end = firstCallOrder('핸들러 끝', handlerEnd)
    const timerCalls = (label: string, spy: OrderedSpy, matches: (i: number) => boolean) =>
      spy.mock.invocationCallOrder
        .map((order, i) => ({ label, order, matched: matches(i) }))
        .filter(({ matched }) => matched)
    const calls = [
      { label: '컨텍스트 등록', order: start },
      ...listenerCalls,
      ...timerCalls('유량 제한기', createLimiter, () => true),
      ...timerCalls(
        '하트비트',
        setIntervalSpy,
        (i) => setIntervalSpy.mock.calls[i]?.[1] === PING_INTERVAL_MS,
      ),
      ...timerCalls(
        '데드라인',
        setTimeoutSpy,
        (i) => setTimeoutSpy.mock.calls[i]?.[1] === DEADLINE_MS,
      ),
      ...timerCalls('system:hello 예약', setImmediateSpy, () => true),
    ]
      .filter(({ order }) => order >= start && order < end)
      .sort((left, right) => left.order - right.order)
      .map(({ label }) => label)

    // 'on close' 둘의 앞뒤는 아래 닫힐 때의 사례가 본다.
    expect(calls).toEqual([
      '컨텍스트 등록',
      '정원 반납 연결',
      '유량 제한기',
      'on close', // 계정 버킷 반납
      '하트비트',
      '데드라인',
      'on pong',
      'system:hello 예약',
      'on message',
      'on close', // 정리
    ])
  })

  it('소켓이 닫히면 정원 반납, 계정 버킷 반납, 연결 정리 차례로 처리한다', async () => {
    // ws 'close'에 붙을 반납 클로저를 감싼다. injectWS의 요청에는 raw 소켓이 없으므로 이 클로저는
    // ws 'close'에서만 불린다.
    const releaseQuota = vi.fn()
    app.addHook('preHandler', (req, _reply, done) => {
      const original = req.releaseQuota
      releaseQuota.mockImplementation(() => original?.())
      req.releaseQuota = releaseQuota
      done()
    })
    await app.ready()
    const releaseAccount = vi.spyOn(app.wsMessageRateLimiter, 'releaseAccount')
    const deleteConnection = vi.spyOn(app.wsConnections, 'delete')

    const ws = await connect()
    ws.terminate()
    await waitFor(() => app.wsConnections.size === 0)

    expect(
      namesInCallOrder({
        '연결 정리': deleteConnection,
        '계정 버킷 반납': releaseAccount,
        '정원 반납': releaseQuota,
      }),
    ).toEqual(['정원 반납', '계정 버킷 반납', '연결 정리'])
  })

  it.each<{ verdict: RateVerdict; queued: boolean }>([
    { verdict: 'accept', queued: true },
    { verdict: 'drop', queued: false },
  ])(
    '유량 검사는 프레임을 받은 자리에서 줄 세우기보다 먼저 한다 ($verdict)',
    async ({ verdict, queued }) => {
      await app.ready()
      await connect()
      const [socket, ctx] = onlyConnection()

      const tailBefore = ctx.frameTail
      let tailAtCheck: Promise<void> | undefined
      const check = vi.fn((): RateVerdict => {
        tailAtCheck = ctx.frameTail
        return verdict
      })
      ctx.rateLimiter = {
        check,
        shouldTerminate: () => false,
        peekConnectionTokens: () => 0,
        peekAccountTokens: () => 0,
      }

      // emit은 리스너를 동기로 부르므로, 돌아온 직후에 검사가 끝나 있어야 한다.
      socket.emit('message', Buffer.from('{ not json'), false)

      expect(check).toHaveBeenCalledTimes(1)
      expect(tailAtCheck).toBe(tailBefore)
      // 버린 프레임은 줄에 아무것도 더하지 않는다.
      expect(ctx.frameTail !== tailBefore).toBe(queued)
    },
  )

  it('서버가 닫기로 한 연결은 그 뒤에 온 프레임을 버린다', async () => {
    await app.ready()
    await connect()
    const [socket, ctx] = onlyConnection()
    // 계정 제한처럼 서버가 closed를 세우고 정리한 뒤, 상대가 close 프레임에 답하지 않은 동안이다.
    ctx.closed = true
    cleanupConnection(app.wsConnections, socket)
    const tailBefore = ctx.frameTail

    socket.emit('message', Buffer.from('{ not json'), false)

    expect(ctx.frameTail).toBe(tailBefore)
  })

  it('close 정리는 ctx.closed를 가장 먼저 세운다', async () => {
    await app.ready()
    const ws = await connect()
    // 월드에 들어간 연결이라야 link-dead 전환까지 정리의 모든 단계를 지난다.
    await enterCommandState(ws)
    const [, ctx] = onlyConnection()
    if (ctx.heartbeat === null || ctx.deadline === null) throw new Error('타이머가 연결되지 않았다')

    let closed = ctx.closed
    const markClosed = vi.fn((value: boolean) => {
      closed = value
    })
    Object.defineProperty(ctx, 'closed', { get: () => closed, set: markClosed })
    const steps = {
      'ctx.closed': markClosed,
      '하트비트 정지': vi.spyOn(ctx.heartbeat, 'stop'),
      '데드라인 해제': vi.spyOn(ctx.deadline, 'clear'),
      '종료 중 확인': vi.spyOn(app.wsShutdown, 'isShuttingDown'),
      'link-dead 전환': vi.spyOn(app.wsSessionRegistry, 'markLinkDead'),
      '연결 정리': vi.spyOn(app.wsConnections, 'delete'),
    }

    ws.terminate()
    await waitFor(() => app.wsConnections.size === 0)

    expect(namesInCallOrder(steps)[0]).toBe('ctx.closed')
    expect(markClosed).toHaveBeenCalledWith(true)
  })
})
