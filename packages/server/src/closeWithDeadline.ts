import type { Duplex } from 'node:stream'
import type { FastifyInstance } from 'fastify'
import type { EntryLogger } from './world/liveCharacterEntry.js'
import { isolateCall, safeLogError } from './ws/isolate.js'

/**
 * 서버를 끌 때 제한 시간 안에 닫히지 않는 연결을 끊는다(shutdown-cuts-stuck-connections 스펙 §3.1).
 *
 * 상대가 협조하지 않으면 `app.close()`가 30초 넘게 걸리거나 끝나지 않아 마지막 저장이 늦어진다.
 */

/** 종료가 연결이 스스로 닫히기를 기다리는 최대 시간(ms). */
export const APP_CLOSE_TIMEOUT_MS = 2_000

export interface CloseWithDeadlineOptions {
  readonly timeoutMs: number
  readonly logger: EntryLogger
  /** `trackUpgradeSockets`가 돌려준 집합. */
  readonly upgradeSockets: ReadonlySet<Duplex>
}

/**
 * 업그레이드에 들어간 소켓을 닫힐 때까지 담는다. listen 전에 부른다.
 *
 * 이 소켓은 HTTP 서버의 연결 목록에서 빠지고, 인증이 끝나기 전에는 웹소켓 목록에도 없다.
 */
export function trackUpgradeSockets(app: FastifyInstance): ReadonlySet<Duplex> {
  const sockets = new Set<Duplex>()
  const track = (_request: unknown, socket: Duplex): void => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  }
  app.server.on('upgrade', track)
  // 플러그인은 닫기를 시작할 때 리스너를 뗀다. 여기만 남으면 뒤늦은 업그레이드를 아무도 처리하지 않는다.
  app.addHook('preClose', (done) => {
    app.server.off('upgrade', track)
    done()
  })
  return sockets
}

/** 남은 연결을 모두 끊고 경고를 한 번 남긴다. 앞 단계의 실패가 다음 끊기를 막지 않으며, 던지지 않는다. */
function cutConnections(
  app: FastifyInstance,
  { timeoutMs, logger, upgradeSockets }: CloseWithDeadlineOptions,
): void {
  const logError = safeLogError(logger)
  const attempt = (step: string, work: () => void): void => {
    isolateCall(logError, { step }, '종료 중 남은 연결을 끊다 실패했다', work)
  }
  let websockets = 0
  attempt('websockets', () => {
    const { clients } = app.websocketServer
    websockets = clients.size
    for (const client of clients) attempt('websocket', () => client.terminate())
  })
  for (const socket of upgradeSockets) attempt('upgradeSocket', () => socket.destroy())
  attempt('http', () => app.server.closeAllConnections())
  attempt('warn', () =>
    logger.warn({ timeoutMs, websockets }, '제한 시간 안에 닫히지 않은 연결을 끊었다'),
  )
}

/**
 * 앱을 닫고, `timeoutMs`가 지나도 끝나지 않으면 남은 연결을 끊는다. 제때 닫히는 연결은 건드리지 않는다.
 *
 * `app.close()`의 오류는 그대로 전달한다. 끊기와 로그의 오류는 전달하지 않고, 끊기의 오류는
 * 로그로 남긴다.
 */
export async function closeWithDeadline(
  app: FastifyInstance,
  options: CloseWithDeadlineOptions,
): Promise<void> {
  const timer = setTimeout(() => cutConnections(app, options), options.timeoutMs)
  try {
    await app.close()
  } finally {
    clearTimeout(timer)
  }
}
