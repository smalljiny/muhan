import type { WebSocket } from '@fastify/websocket'
import { describe, expect, it, vi } from 'vitest'
import { createAdminSessions } from './adminSessions.js'
import { cleanupConnection, createConnectionContext, type ConnectionContext } from './connection.js'
import { hydrateAndEnter } from './fsm/worldEntry.js'
import { ConnectionState, type SessionContext } from './fsm/sessionModel.js'
import { createResolveDisconnect } from './resolveDisconnect.js'
import { createSessionLifecycle } from './sessionLifecycle.js'
import type { SessionEndContext } from './sessionLifecyclePort.js'
import { createSessionRegistry } from './sessionRegistry.js'

/** 운영자가 보는 접속 목록과 한 계정의 접속 끊기(essential-admin-commands 스펙 §3.4·§3.5). */

function setup() {
  const registry = createSessionRegistry({ clearTimeoutFn: vi.fn() })
  let nowMs = 0
  const sessions = createAdminSessions({
    registry,
    connections: new Map(),
    resolveDisconnect: vi.fn(),
    now: () => nowMs,
    logFailure: vi.fn(),
  })
  const connect = (lastCommandAt: number | null): ConnectionContext => ({
    ...createConnectionContext(),
    lastCommandAt,
  })
  return {
    registry,
    sessions,
    connect,
    enter: (characterId: string, lastCommandAt: number | null = 0) =>
      registry.register(characterId, `acc-${characterId}`, connect(lastCommandAt), terminate),
    setNow: (ms: number) => {
      nowMs = ms
    },
  }
}
const terminate = vi.fn()
const noTimer = () => 0 as unknown as NodeJS.Timeout

describe('createAdminSessions — list', () => {
  it('들어온 차례로 준다', () => {
    const h = setup()
    h.enter('b')
    h.enter('a')
    h.enter('c')

    expect(h.sessions.list().map(({ characterId }) => characterId)).toEqual(['b', 'a', 'c'])
  })

  it('끊겨 기다리는 사람은 자리를 지키고 마지막 명령부터 잰다', () => {
    const h = setup()
    const first = h.enter('a', 1_000)
    h.enter('b', 4_000)

    h.registry.markLinkDead(first, noTimer)
    h.setNow(11_000)

    expect(h.sessions.list()).toEqual([
      { characterId: 'a', idleSeconds: 10, disconnected: true },
      { characterId: 'b', idleSeconds: 7, disconnected: false },
    ])
  })

  it('다시 붙으면 새 연결의 시각으로 재고 끊김을 거둔다', () => {
    const h = setup()
    const dead = h.registry.markLinkDead(h.enter('a', 0), noTimer)
    if (dead === null) throw new Error('끊긴 바인딩이 없다')

    h.registry.rebind(dead, h.connect(8_000))
    h.setNow(10_000)

    expect(h.sessions.list()).toEqual([{ characterId: 'a', idleSeconds: 2, disconnected: false }])
  })

  it.each([
    [0, 0],
    [999, 0],
    [1_000, 1],
    [59_999.9, 59],
  ])('지난 %d밀리초는 내림해 %i초다', (elapsed, idleSeconds) => {
    const h = setup()
    h.enter('a', 500)
    h.setNow(500 + elapsed)

    expect(h.sessions.list()).toMatchObject([{ idleSeconds }])
  })

  it('적힌 시각이 없으면 0초다', () => {
    const h = setup()
    h.enter('a', null)
    h.setNow(5_000)

    expect(h.sessions.list()).toMatchObject([{ idleSeconds: 0 }])
  })

  it('아무도 없으면 빈 목록이다', () => {
    expect(setup().sessions.list()).toEqual([])
  })
})

/** 실 레지스트리·종결 함수·수명주기에 가짜 소켓을 붙인다. `teardown`은 `plugin.ts`의 것과 같은 일을 한다. */
function setupConnections() {
  const registry = createSessionRegistry()
  const connections = new Map<WebSocket, ConnectionContext>()
  const onSessionEnd = vi.fn<(ctx: SessionEndContext) => void>()
  const resolveDisconnect = vi.fn(
    createResolveDisconnect({
      registry,
      port: { onSessionEnd },
      teardown: ({ connection }) => {
        for (const [socket, ctx] of connections) {
          if (ctx !== connection) continue
          cleanupConnection(connections, socket)
          socket.close()
        }
      },
      logPortFailure: vi.fn(),
    }),
  )
  const lifecycle = createSessionLifecycle({
    registry,
    resolveDisconnect,
    graceMs: () => 60_000,
    idleMs: () => 60_000,
    now: () => 0,
  })
  const logFailure = vi.fn()
  const sessions = createAdminSessions({
    registry,
    connections,
    resolveDisconnect,
    now: () => 0,
    logFailure,
  })

  /** 캐릭터를 고르는 중인 접속. */
  function connect(accountId: string) {
    const close = vi.fn()
    const socket = { close } as unknown as WebSocket
    const stopHeartbeat = vi.fn()
    const ctx: ConnectionContext = {
      ...createConnectionContext(),
      account: { accountId },
      heartbeat: { stop: stopHeartbeat } as unknown as ConnectionContext['heartbeat'],
    }
    connections.set(socket, ctx)
    return { ctx, socket, close, stopHeartbeat }
  }
  /** 게임 안의 접속. */
  function enter(accountId: string, characterId: string) {
    const connection = connect(accountId)
    lifecycle.enterWorld(connection.ctx, accountId, characterId)
    connection.ctx.state = ConnectionState.command
    return connection
  }
  /** 소켓의 close 이벤트가 하는 일(`gameSocket.ts`). */
  function socketClosed({ ctx, socket }: ReturnType<typeof connect>) {
    ctx.closed = true
    lifecycle.handleClose(ctx)
    cleanupConnection(connections, socket)
  }
  return {
    registry,
    connections,
    lifecycle,
    sessions,
    onSessionEnd,
    resolveDisconnect,
    logFailure,
    connect,
    enter,
    socketClosed,
  }
}

const TARGET = 'acc-kim'
const ended = (characterId: string) => [{ accountId: TARGET, characterId, reason: 'restricted' }]

describe('createAdminSessions — disconnect', () => {
  it('게임 안과 캐릭터 고르는 중인 접속을 모두 끊고 다른 계정은 그대로 둔다', () => {
    const h = setupConnections()
    const playing = h.enter(TARGET, 'kim')
    const second = h.enter(TARGET, 'lee')
    const choosing = h.connect(TARGET)
    const otherPlaying = h.enter('acc-other', 'other')
    const otherChoosing = h.connect('acc-other')

    h.sessions.disconnect(TARGET)

    expect(h.onSessionEnd.mock.calls).toEqual([ended('kim'), ended('lee')])
    for (const one of [playing, second, choosing]) {
      expect(one.close).toHaveBeenCalledOnce()
      expect(one.stopHeartbeat).toHaveBeenCalledOnce()
    }
    expect([...h.connections.values()]).toEqual([otherPlaying.ctx, otherChoosing.ctx])
    for (const one of [otherPlaying, otherChoosing]) {
      expect(one.ctx.closed).toBe(false)
      expect(one.close).not.toHaveBeenCalled()
    }
    expect(h.registry.listBindings().map(({ characterId }) => characterId)).toEqual(['other'])
    expect(h.sessions.isConnected(TARGET)).toBe(false)
    expect(h.logFailure).not.toHaveBeenCalled()
  })

  it('늦게 온 소켓 close가 끊긴 세션을 재연결 대기로 되살리지 않는다', () => {
    const h = setupConnections()
    const playing = h.enter(TARGET, 'kim')

    h.sessions.disconnect(TARGET)
    h.socketClosed(playing)

    expect(h.registry.get('kim')).toBeUndefined()
    expect(h.onSessionEnd).toHaveBeenCalledOnce()
  })

  it('끊겨 기다리는 세션을 기다림 없이 끝낸다', () => {
    const h = setupConnections()
    h.socketClosed(h.enter(TARGET, 'kim'))
    expect(h.registry.get('kim')?.link).toBe('link-dead')

    h.sessions.disconnect(TARGET)

    expect(h.onSessionEnd.mock.calls).toEqual([ended('kim')])
    expect(h.registry.get('kim')).toBeUndefined()
  })

  it('들어가는 중이던 접속은 읽기가 끝나도 등록되지 않는다', async () => {
    const h = setupConnections()
    const entering = h.connect(TARGET)
    let loaded = (): void => undefined
    const hydrate = () => new Promise<void>((resolve) => (loaded = resolve))
    const enterWorld = vi.fn((id: string) => h.lifecycle.enterWorld(entering.ctx, TARGET, id))
    const session = {
      isClosed: () => entering.ctx.closed,
      enterWorld,
      liveWorld: { hydrate },
    } as unknown as SessionContext
    const entry = hydrateAndEnter(session, 'kim', ConnectionState.characterSelect)

    h.sessions.disconnect(TARGET)
    loaded()

    expect(await entry).toBe(ConnectionState.characterSelect)
    expect(enterWorld).not.toHaveBeenCalled()
    expect(h.registry.listBindings()).toEqual([])
    expect(entering.close).toHaveBeenCalledOnce()
  })

  it('하나라도 끝내거나 닫기 전에 그 계정의 모든 접속에 closed를 세운다', () => {
    const h = setupConnections()
    const mine = [h.connect(TARGET), h.enter(TARGET, 'kim'), h.enter(TARGET, 'lee')]
    const seen: boolean[][] = []
    const look = () => seen.push(mine.map(({ ctx }) => ctx.closed))
    h.onSessionEnd.mockImplementation(look)
    for (const { close } of mine) close.mockImplementation(look)

    h.sessions.disconnect(TARGET)

    expect(seen).toEqual(Array(5).fill([true, true, true]))
  })

  it('접속 하나를 끊다가 던져도 나머지를 끊고 실패를 남긴다', () => {
    const h = setupConnections()
    const fail = () => {
      throw new Error('닫기 실패')
    }
    const first = h.enter(TARGET, 'kim')
    const second = h.enter(TARGET, 'lee')
    const third = h.connect(TARGET)
    const last = h.connect(TARGET)
    first.close.mockImplementation(fail)
    third.close.mockImplementation(fail)

    expect(() => h.sessions.disconnect(TARGET)).not.toThrow()

    expect(h.onSessionEnd.mock.calls).toEqual([ended('kim'), ended('lee')])
    for (const { close } of [first, second, third, last]) expect(close).toHaveBeenCalledOnce()
    expect(h.logFailure).toHaveBeenCalledTimes(2)
  })

  it('세션의 종결이 소켓을 닫기 전에 던지면 그 소켓은 남은 접속으로 닫는다', () => {
    const h = setupConnections()
    const playing = h.enter(TARGET, 'kim')
    h.resolveDisconnect.mockImplementationOnce(() => {
      throw new Error('종결 실패')
    })

    h.sessions.disconnect(TARGET)

    expect(playing.close).toHaveBeenCalledOnce()
    expect(h.connections.size).toBe(0)
    expect(h.logFailure).toHaveBeenCalledOnce()
  })

  it('접속이 없으면 아무것도 하지 않는다', () => {
    const h = setupConnections()
    h.enter('acc-other', 'other')

    h.sessions.disconnect(TARGET)

    expect(h.resolveDisconnect).not.toHaveBeenCalled()
    expect(h.connections.size).toBe(1)
  })
})

describe('createAdminSessions — isConnected', () => {
  it('게임 안, 끊겨 기다리는 중, 캐릭터 고르는 중을 센다', () => {
    const h = setupConnections()
    expect(h.sessions.isConnected(TARGET)).toBe(false)

    h.connect('acc-other')
    expect(h.sessions.isConnected(TARGET)).toBe(false)

    const playing = h.enter(TARGET, 'kim')
    expect(h.sessions.isConnected(TARGET)).toBe(true)
    h.socketClosed(playing)
    expect(h.connections.size).toBe(1)
    expect(h.sessions.isConnected(TARGET)).toBe(true)

    h.sessions.disconnect(TARGET)
    expect(h.sessions.isConnected(TARGET)).toBe(false)
    h.connect(TARGET)
    expect(h.sessions.isConnected(TARGET)).toBe(true)
  })

  it('이미 닫힌 접속은 세지 않는다', () => {
    const h = setupConnections()
    h.connect(TARGET).ctx.closed = true

    expect(h.sessions.isConnected(TARGET)).toBe(false)
  })
})
