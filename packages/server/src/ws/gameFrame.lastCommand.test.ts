import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { WebSocket } from '@fastify/websocket'
import { resetConfigForTests } from '../config/env.js'
import { createConnectionContext } from './connection.js'
import { ConnectionState } from './fsm/sessionFsm.js'
import { createFrameProcessor, type FrameProcessorDeps } from './gameFrame.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry } from './router.js'
import { createSessionRegistry } from './sessionRegistry.js'
import {
  DEFAULT_TEST_ORIGIN,
  buildSeededApp,
  enterCommandState,
  injectAuthedWS,
} from './wsTestClient.testutil.js'

/**
 * 마지막 명령의 시각(essential-admin-commands 스펙 §3.4). 처리된 명령에서만 바뀌고, 그때는 늘 idle 타이머를 다시
 * 거는 때와 같다.
 */

const ENTERED_AT = 1_000
const ECHO = { type: 'debug:echo', text: '핑' }

/** 월드에 들어온 연결 하나와 프레임 처리기. 시계는 `setNow`로 바꾼다. */
function setup() {
  const registry = createSessionRegistry()
  const arm = vi.fn()
  const ctx = createConnectionContext()
  ctx.ready = true
  ctx.state = ConnectionState.command
  ctx.account = { accountId: 'acc-1' }
  ctx.idle = { arm, clear: vi.fn() }
  ctx.lastCommandAt = ENTERED_AT
  registry.register('char-1', 'acc-1', ctx, vi.fn())
  let nowMs = ENTERED_AT
  const unused = () => {
    throw new Error('부르지 않는다')
  }
  const processFrame = createFrameProcessor({
    sessionAuth: {} as FrameProcessorDeps['sessionAuth'],
    registry,
    lifecycle: { enterWorld: unused },
    resolveDisconnect: vi.fn(),
    commandRegistry: createCommandRegistry({ deliver: () => {} }),
    permissionPort: createPermissivePermissionAdapter(),
    liveWorld: undefined,
    safeSend: vi.fn(),
    now: () => nowMs,
    log: { error: vi.fn() },
  })
  const connection = {
    ctx,
    socket: {} as WebSocket,
    deadline: { rearm: vi.fn(), clear: vi.fn() },
  }
  return {
    registry,
    ctx,
    arm,
    setNow: (ms: number) => {
      nowMs = ms
    },
    send: (frame: unknown) =>
      processFrame(
        connection,
        Buffer.from(typeof frame === 'string' ? frame : JSON.stringify(frame)),
      ),
  }
}

describe('프레임 처리 — 마지막 명령의 시각', () => {
  it('처리된 명령마다 idle 타이머와 함께 바뀐다', async () => {
    const h = setup()

    h.setNow(5_000)
    await h.send(ECHO)
    expect(h.ctx.lastCommandAt).toBe(5_000)
    expect(h.arm).toHaveBeenCalledTimes(1)

    h.setNow(7_000)
    await h.send(ECHO)
    expect(h.ctx.lastCommandAt).toBe(7_000)
    expect(h.arm).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['JSON이 아닌 프레임', '{ 깨진 글'],
    ['모르는 명령', { type: 'nope:1' }],
    ['형식이 틀린 명령', { type: 'debug:echo' }],
    ['중복 핸드셰이크', { type: 'system:ready', protocolVersion: 1 }],
  ])('잘못된 프레임에서는 둘 다 그대로다 — %s', async (_name, frame) => {
    const h = setup()

    h.setNow(5_000)
    await h.send(frame)

    expect(h.ctx.lastCommandAt).toBe(ENTERED_AT)
    expect(h.arm).not.toHaveBeenCalled()
  })

  it('끝난 세션에 늦게 온 명령에서는 둘 다 그대로다', async () => {
    const h = setup()
    h.registry.remove('char-1')

    h.setNow(5_000)
    await h.send(ECHO)

    expect(h.ctx.lastCommandAt).toBe(ENTERED_AT)
    expect(h.arm).not.toHaveBeenCalled()
  })
})

describe('실제 연결 — 마지막 명령의 시각', () => {
  let savedEnv: NodeJS.ProcessEnv

  beforeAll(() => {
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    resetConfigForTests()
  })

  afterAll(() => {
    process.env = savedEnv
    resetConfigForTests()
  })

  it('들어올 때 적고, 유량 제한에 걸린 프레임과 ping에서는 바뀌지 않는다', async () => {
    const app = buildSeededApp()
    await app.ready()
    const ws = await injectAuthedWS(app)
    const reader = await enterCommandState(ws)
    const ctx = [...app.wsConnections.values()][0]
    if (ctx === undefined || ctx.rateLimiter === null) throw new Error('연결이 없다')
    expect(ctx.lastCommandAt).toBeGreaterThan(0)
    expect(ctx.lastCommandAt).toBeLessThanOrEqual(performance.now())

    ctx.idle?.clear()
    const arm = vi.fn()
    ctx.idle = { arm, clear: vi.fn() }
    ctx.lastCommandAt = -1
    const check = vi.spyOn(ctx.rateLimiter, 'check').mockReturnValueOnce('drop-warn')

    ws.send(JSON.stringify(ECHO))
    expect(await reader.next()).toMatchObject({ type: 'error', code: 'rate_limited' })
    const ponged = new Promise((resolve) => ws.once('pong', resolve))
    ws.ping()
    await ponged

    expect(check).toHaveBeenCalledTimes(1)
    expect(ctx.lastCommandAt).toBe(-1)
    expect(arm).not.toHaveBeenCalled()

    // 같은 연결에서 받아들인 명령은 둘 다 바꾼다.
    ws.send(JSON.stringify(ECHO))
    expect(await reader.next()).toMatchObject({ type: 'debug:echo:result' })
    expect(ctx.lastCommandAt).toBeGreaterThan(0)
    expect(arm).toHaveBeenCalledTimes(1)

    ws.terminate()
    await app.close()
  })
})
