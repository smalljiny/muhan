import type { WebSocket } from '@fastify/websocket'
import type { AccountConnections } from '../admin/restrictAccount.js'
import { cleanupConnection, type ConnectionContext } from './connection.js'
import type { SessionRegistry, TerminateCallback } from './sessionRegistry.js'

/** 운영자가 보는 접속 하나(essential-admin-commands 스펙 §3.4). 주소와 친 명령은 담지 않는다. */
export interface AdminSession {
  readonly characterId: string
  /** 마지막 명령 뒤 지난 초(내림). */
  readonly idleSeconds: number
  /** 접속이 끊겨 다시 붙기를 기다린다. */
  readonly disconnected: boolean
}

export interface AdminSessions extends AccountConnections {
  /** 게임에 들어온 접속 전부. 차례는 들어온 차례다. */
  list(): readonly AdminSession[]
}

export interface AdminSessionsDeps {
  readonly registry: Pick<SessionRegistry, 'listBindings'>
  /** 열린 소켓 전부 — 캐릭터를 고르거나 들어가는 중인 접속은 여기에만 있다. */
  readonly connections: Map<WebSocket, ConnectionContext>
  readonly resolveDisconnect: TerminateCallback
  /** `ConnectionContext.lastCommandAt`을 적는 시계와 같은 단조 시계(ms). */
  readonly now: () => number
  /** 접속 하나를 끊지 못했을 때 남긴다. */
  readonly logFailure: (err: unknown) => void
}

/** 접속 목록과 한 계정의 접속 끊기를 세션 레지스트리와 열린 소켓 위에 만든다. */
export function createAdminSessions(deps: AdminSessionsDeps): AdminSessions {
  const { registry, connections, resolveDisconnect, now, logFailure } = deps

  const bindingsOf = (accountId: string) =>
    registry.listBindings().filter((binding) => binding.accountId === accountId)
  const connectionsOf = (accountId: string) =>
    [...connections].filter(([, ctx]) => ctx.account?.accountId === accountId)

  /** 한 접속의 실패가 나머지를 막지 않게 한다. */
  const attempt = (work: () => void): void => {
    try {
      work()
    } catch (err) {
      logFailure(err)
    }
  }

  return {
    list() {
      const nowMs = now()
      return registry.listBindings().map(({ characterId, connection, link }) => ({
        characterId,
        idleSeconds: Math.floor((nowMs - (connection.lastCommandAt ?? nowMs)) / 1000),
        disconnected: link === 'link-dead',
      }))
    },
    isConnected: (accountId) =>
      bindingsOf(accountId).length > 0 || connectionsOf(accountId).some(([, ctx]) => !ctx.closed),
    disconnect(accountId) {
      // closed를 모두 먼저 세운다. DB를 기다리던 진입이 깨어나 등록하지 못한다. 종결과 소켓의 'close' 처리는
      // closed를 보지 않으므로 저장과 정리는 평소대로 된다.
      for (const [, ctx] of connectionsOf(accountId)) ctx.closed = true
      for (const binding of bindingsOf(accountId)) {
        attempt(() => resolveDisconnect(binding, 'restricted'))
      }
      // 종결이 정리한 소켓은 connections에서 빠졌으므로 남은 것만 닫는다.
      for (const [socket] of connectionsOf(accountId)) {
        attempt(() => {
          cleanupConnection(connections, socket)
          socket.close()
        })
      }
    },
  }
}
