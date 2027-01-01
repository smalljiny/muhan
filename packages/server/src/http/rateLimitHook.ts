import type { FastifyInstance } from 'fastify'
import { clientKey } from './clientKey.js'
import { createRequestRateLimiter } from './requestRateLimiter.js'

const HEALTH_URL = '/health'

/** 한 주소에서 받는 요청의 한도. */
export interface HttpRateLimit {
  /** 한꺼번에 받는 요청 수. */
  readonly capacity: number
  /** 1초에 채워지는 수. */
  readonly refillPerSec: number
  /** 뒤로 가지 않는 시계(ms). 없으면 `performance.now()`다. */
  readonly now?: () => number
}

/**
 * 접속한 쪽의 IP마다 요청을 세어 한도를 넘으면 쿠키, Origin, 본문을 보기 전에 429로 끝낸다.
 *
 * 앱 루트에 걸어 없는 경로와 게임 소켓의 업그레이드도 센다. 상태 확인이 막히면 안 되므로 `/health`는 세지 않는다.
 */
export function registerRateLimit(app: FastifyInstance, limits: HttpRateLimit): void {
  const limiter = createRequestRateLimiter({
    capacity: limits.capacity,
    refillPerSec: limits.refillPerSec,
    now: limits.now ?? (() => performance.now()),
  })

  app.addHook('onRequest', (request, reply, done) => {
    if (request.routeOptions.url === HEALTH_URL) {
      done()
      return
    }
    const result = limiter.check(clientKey(request.ip))
    if (result.allowed) {
      done()
      return
    }
    // 웹소켓 플러그인은 자기 훅을 지난 업그레이드만 정리한다. 그보다 먼저 끝내므로 소켓을 직접 끊는다.
    if (request.headers.upgrade !== undefined) {
      reply.header('connection', 'close')
      reply.raw.once('finish', () => request.raw.socket.destroy())
    }
    reply
      .code(429)
      .header('retry-after', String(result.retryAfterSec))
      .header('cache-control', 'no-store')
      .send({ error: 'too_many_requests' })
  })
}
