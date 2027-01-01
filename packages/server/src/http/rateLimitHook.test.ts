import type { FastifyInstance, InjectOptions } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../app.js'
import { createSeededAuthAdapter, SEED_VALID_COOKIE } from '../auth/seedSessionAuth.testutil.js'
import { registerSessionRoutes } from '../auth/sessionRoutes.js'
import { makeGoogleLogin } from '../auth/sessionRoutes.testutil.js'
import { resetConfigForTests } from '../config/env.js'

const SESSION_URL = '/auth/session'

let savedEnv: NodeJS.ProcessEnv
let app: FastifyInstance | undefined
let nowMs: number

beforeEach(() => {
  savedEnv = { ...process.env }
  process.env.MONGODB_URI = 'mongodb://localhost:27017'
  process.env.WS_ALLOWED_ORIGINS = 'https://game.example.com'
  resetConfigForTests()
  nowMs = 0
})

afterEach(async () => {
  await app?.close()
  app = undefined
  process.env = savedEnv
  resetConfigForTests()
})

/** 1초에 하나씩 차고 시계가 멈춘 앱을 만든다. */
function start(capacity: number, deps: Parameters<typeof buildApp>[0] = {}): FastifyInstance {
  app = buildApp({
    logLevel: 'fatal',
    httpRateLimit: { capacity, refillPerSec: 1, now: () => nowMs },
    ...deps,
  })
  return app
}

async function status(target: FastifyInstance, options: InjectOptions | string): Promise<number> {
  return (await target.inject(options)).statusCode
}

describe('IP별 요청 제한', () => {
  it('한도를 넘으면 429로 답하고 시간이 지나면 다시 받는다', async () => {
    const target = start(1)
    target.get('/probe', () => Promise.resolve('ok'))
    expect(await status(target, '/probe')).toBe(200)

    const blocked = await target.inject('/probe')

    expect(blocked.statusCode).toBe(429)
    expect(blocked.body).toBe('{"error":"too_many_requests"}')
    expect(blocked.headers['retry-after']).toBe('1')
    expect(blocked.headers['cache-control']).toBe('no-store')

    nowMs = 1000
    expect(await status(target, '/probe')).toBe(200)
  })

  it('/health는 세지도 막지도 않는다', async () => {
    const target = start(2)
    for (const url of ['/health', '/health?x=1', '/health']) {
      expect(await status(target, url)).toBe(200)
    }

    expect(await status(target, '/nowhere')).toBe(404)
    expect(await status(target, '/nowhere')).toBe(404)
    expect(await status(target, '/nowhere')).toBe(429)

    expect(await status(target, '/health')).toBe(200)
    expect(await status(target, '/health?x=1')).toBe(200)
  })

  it('없는 경로도 세고 막는다', async () => {
    const target = start(1)
    expect(await status(target, '/nowhere')).toBe(404)
    expect(await status(target, '/healthz')).toBe(429)
  })

  it('IPv6는 앞 64비트로 묶어 센다', async () => {
    const target = start(1)
    const from = (remoteAddress: string) => status(target, { url: '/nowhere', remoteAddress })

    expect(await from('2001:db8::1')).toBe(404)
    expect(await from('2001:db8::2')).toBe(429)
    expect(await from('2001:db8:0:1::1')).toBe(404)
  })

  it('한도를 주지 않으면 막지 않는다', async () => {
    app = buildApp({ logLevel: 'fatal' })
    const seen = new Set<number>()
    for (let i = 0; i < 200; i += 1) seen.add(await status(app, '/nowhere'))

    expect([...seen]).toEqual([404])
  })
})

describe('IP별 요청 제한과 세션 라우트', () => {
  function startWithSession(capacity: number) {
    const sessionAuth = createSeededAuthAdapter()
    const validate = vi.spyOn(sessionAuth, 'validateSessionCookie')
    const target = start(capacity, { sessionAuth })
    registerSessionRoutes(target, { ...makeGoogleLogin().login, sessionAuth })
    return { target, validate }
  }

  it('Origin과 본문보다 먼저 막는다', async () => {
    const { target } = startWithSession(1)
    const post: InjectOptions = {
      method: 'POST',
      url: SESSION_URL,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ idToken: 'x'.repeat(16 * 1024) }),
    }

    expect(await status(target, post)).toBe(403)
    expect(await status(target, post)).toBe(429)
  })

  it('막힌 요청의 쿠키는 검증하지 않는다', async () => {
    const { target, validate } = startWithSession(1)
    const get: InjectOptions = {
      url: SESSION_URL,
      headers: { cookie: `__session=${SEED_VALID_COOKIE}; __Host-session=${SEED_VALID_COOKIE}` },
    }

    expect(await status(target, get)).toBe(200)
    expect(validate).toHaveBeenCalledTimes(1)
    expect(await status(target, get)).toBe(429)
    expect(validate).toHaveBeenCalledTimes(1)
  })
})

describe('IP별 요청 제한과 trustProxy', () => {
  const from = (target: FastifyInstance, forwardedFor: string) =>
    status(target, { url: '/nowhere', headers: { 'x-forwarded-for': forwardedFor } })

  it('참이면 마지막 주소로 나누어 세고 앞쪽에 지어낸 주소는 보지 않는다', async () => {
    const target = start(1, { trustProxy: true })

    expect(await from(target, '203.0.113.1')).toBe(404)
    expect(await from(target, '203.0.113.2')).toBe(404)
    expect(await from(target, '203.0.113.1')).toBe(429)
    expect(await from(target, '203.0.113.99, 203.0.113.1')).toBe(429)
  })

  it('거짓이면 머리글을 바꿔도 같은 버킷이다', async () => {
    const target = start(1, { trustProxy: false })

    expect(await from(target, '203.0.113.1')).toBe(404)
    expect(await from(target, '203.0.113.2')).toBe(429)
  })
})
