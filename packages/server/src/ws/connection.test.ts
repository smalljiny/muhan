import { describe, it, expect, vi } from 'vitest'
import type { WebSocket } from 'ws'
import {
  createConnectionContext,
  cleanupConnection,
  type ConnectionContext,
  type IdleTimer,
} from './connection.js'
import { ConnectionState } from './fsm/sessionFsm.js'
import type { Deadline } from './deadline.js'
import type { Heartbeat } from './heartbeat.js'
import type { ConnectionRateLimiter } from './messageRateLimiter.js'

// cleanupConnection의 누수 방어선을 소켓 없이 단위 검증한다(플러그인 e2e는 size만 보므로 clear 회귀를
// 못 잡는다). Map 키는 fake 소켓을 WebSocket으로 캐스팅해 참조 동등성만 쓴다(메서드 미호출).

/** 참조 키로만 쓰는 fake 소켓. cleanupConnection은 소켓 메서드를 부르지 않는다. */
function fakeSocket(): WebSocket {
  return {} as unknown as WebSocket
}

/** clear를 스파이하는 fake Deadline. */
function fakeDeadline(): Deadline & { clear: ReturnType<typeof vi.fn> } {
  return { rearm: vi.fn<() => void>(), clear: vi.fn<() => void>() }
}

/** stop을 스파이하는 fake Heartbeat. */
function fakeHeartbeat(): Heartbeat & { stop: ReturnType<typeof vi.fn> } {
  return { start: vi.fn<() => void>(), stop: vi.fn<() => void>(), notePong: vi.fn<() => void>() }
}

/** clear를 스파이하는 fake IdleTimer. 팩토리는 Story 6이라 여기선 슬롯 clear만 검증한다. */
function fakeIdle(): IdleTimer & { clear: ReturnType<typeof vi.fn> } {
  return { arm: vi.fn<() => void>(), clear: vi.fn<() => void>() }
}

/**
 * fake ConnectionRateLimiter. 슬롯 참조로만 쓴다 — cleanupConnection은 이 핸들의 메서드를 부르지 않는다
 * (계정 버킷 반납은 close 리스너 담당, cleanup은 슬롯 null화만 한다).
 */
function fakeRateLimiter(): ConnectionRateLimiter {
  return {
    check: vi.fn(() => 'accept' as const),
    shouldTerminate: vi.fn(() => false),
    peekConnectionTokens: vi.fn(() => 0),
    peekAccountTokens: vi.fn(() => 0),
  }
}

describe('cleanupConnection', () => {
  it('createConnectionContext는 deadline 슬롯을 null로 둔다', () => {
    const ctx = createConnectionContext()
    expect(ctx.deadline).toBeNull()
  })

  it('createConnectionContext는 heartbeat 슬롯을 null로 둔다', () => {
    expect(createConnectionContext().heartbeat).toBeNull()
  })

  it('heartbeat 슬롯이 non-null이면 stop을 한 번 부르고 null로 비운다', () => {
    const socket = fakeSocket()
    const hb = fakeHeartbeat()
    const connections = new Map<WebSocket, ConnectionContext>()
    const ctx = createConnectionContext()
    // 다른 슬롯 분기를 격리하기 위해 deadline·idle은 null로 두고 heartbeat만 연결한다.
    ctx.deadline = null
    ctx.idle = null
    ctx.heartbeat = hb
    connections.set(socket, ctx)

    cleanupConnection(connections, socket)

    expect(hb.stop).toHaveBeenCalledTimes(1)
    expect(ctx.heartbeat).toBeNull()
    expect(connections.has(socket)).toBe(false)
  })

  it('createConnectionContext는 idle 슬롯을 null로 둔다', () => {
    const ctx = createConnectionContext()
    expect(ctx.idle).toBeNull()
  })

  it('idle 슬롯이 non-null이면 clear한다(누수 방어선)', () => {
    const socket = fakeSocket()
    const idle = fakeIdle()
    const connections = new Map<WebSocket, ConnectionContext>()
    const ctx = createConnectionContext()
    ctx.heartbeat = null
    ctx.deadline = null
    ctx.idle = idle
    connections.set(socket, ctx)

    cleanupConnection(connections, socket)

    expect(idle.clear).toHaveBeenCalledTimes(1)
    expect(connections.has(socket)).toBe(false)
  })

  it('deadline 슬롯이 non-null이면 clear한 뒤 null로 비운다(누수 방어선)', () => {
    const socket = fakeSocket()
    const deadline = fakeDeadline()
    const connections = new Map<WebSocket, ConnectionContext>()
    const ctx = createConnectionContext()
    // 하트비트 분기를 격리하기 위해 heartbeat는 null로 두고 deadline만 연결한다.
    ctx.heartbeat = null
    ctx.deadline = deadline
    connections.set(socket, ctx)

    cleanupConnection(connections, socket)

    expect(deadline.clear).toHaveBeenCalledTimes(1)
    expect(ctx.deadline).toBeNull()
    expect(connections.has(socket)).toBe(false)
  })

  it('createConnectionContext는 rateLimiter 슬롯을 null로 둔다', () => {
    const ctx = createConnectionContext()
    expect(ctx.rateLimiter).toBeNull()
  })

  it('rateLimiter 슬롯이 non-null이면 null로 비운다(계정 반납은 close 리스너 담당, 슬롯만 정리)', () => {
    const socket = fakeSocket()
    const connections = new Map<WebSocket, ConnectionContext>()
    const ctx = createConnectionContext()
    // 다른 슬롯 분기를 격리하기 위해 heartbeat·deadline·idle은 null로 두고 rateLimiter만 연결한다.
    ctx.heartbeat = null
    ctx.deadline = null
    ctx.idle = null
    ctx.rateLimiter = fakeRateLimiter()
    connections.set(socket, ctx)

    cleanupConnection(connections, socket)

    // 슬롯을 null로 비운다 — releaseAccount는 여기서 부르지 않는다(별도 close 리스너 담당).
    expect(ctx.rateLimiter).toBeNull()
    expect(connections.has(socket)).toBe(false)
  })

  it('rateLimiter가 null이어도 안전하게 정리한다(idempotent 방어선)', () => {
    const socket = fakeSocket()
    const connections = new Map<WebSocket, ConnectionContext>()
    const ctx = createConnectionContext()
    ctx.heartbeat = null
    ctx.deadline = null
    ctx.idle = null
    ctx.rateLimiter = null
    connections.set(socket, ctx)

    expect(() => cleanupConnection(connections, socket)).not.toThrow()
    expect(ctx.rateLimiter).toBeNull()
    expect(connections.has(socket)).toBe(false)
  })

  it('deadline이 null이어도 안전하게 정리한다(idempotent 방어선)', () => {
    const socket = fakeSocket()
    const connections = new Map<WebSocket, ConnectionContext>()
    const ctx = createConnectionContext()
    ctx.heartbeat = null
    ctx.deadline = null
    connections.set(socket, ctx)

    expect(() => cleanupConnection(connections, socket)).not.toThrow()
    expect(connections.has(socket)).toBe(false)
  })
})

describe('createConnectionContext', () => {
  it('신규 연결은 항상 characterSelect로 시작한다', () => {
    expect(createConnectionContext().state).toBe(ConnectionState.characterSelect)
  })

  it('마지막 명령의 시각은 비어 있고, 정리해도 적은 값이 남는다', () => {
    const ctx = createConnectionContext()
    expect(ctx.lastCommandAt).toBeNull()

    const socket = fakeSocket()
    ctx.lastCommandAt = 1_000
    cleanupConnection(new Map([[socket, ctx]]), socket)

    expect(ctx.lastCommandAt).toBe(1_000)
  })
})
