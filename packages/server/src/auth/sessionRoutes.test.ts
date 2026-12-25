import type { FastifyInstance, InjectOptions } from 'fastify'
import { authSessionResponseSchema } from 'shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../app.js'
import { resetConfigForTests } from '../config/env.js'
import { InMemorySessionAuthAdapter } from './inMemorySessionAuthAdapter.js'
import { registerSessionRoutes } from './sessionRoutes.js'
import {
  accountOf,
  FRESH_TOKEN,
  ID_TOKEN,
  ISSUED_COOKIE,
  makeGoogleLogin,
  NOW_MS,
  UID,
  WEB_CONFIG,
} from './sessionRoutes.testutil.js'

const ORIGIN = 'https://game.example.com'
const URL = '/auth/session'
const ISSUED_SET_COOKIE = `__Host-session=${ISSUED_COOKIE}; Path=/; Max-Age=1209600; HttpOnly; Secure; SameSite=Strict`
const CLEARED_SET_COOKIE = '__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict'
const DEV_CLEARED_SET_COOKIE = '__session=; Path=/; Max-Age=0; HttpOnly'
const BODY_LIMIT = 16 * 1024

let savedEnv: NodeJS.ProcessEnv
let app: FastifyInstance
let sessionAuth: InMemorySessionAuthAdapter
let google: ReturnType<typeof makeGoogleLogin>

beforeEach(() => {
  savedEnv = { ...process.env }
  process.env.MONGODB_URI = 'mongodb://localhost:27017'
  process.env.WS_ALLOWED_ORIGINS = ORIGIN
  resetConfigForTests()
  sessionAuth = new InMemorySessionAuthAdapter()
  google = makeGoogleLogin()
  app = buildApp({ sessionAuth })
  registerSessionRoutes(app, { ...google.login, sessionAuth })
})

afterEach(async () => {
  await app.close()
  process.env = savedEnv
  resetConfigForTests()
})

/** 허용된 Origin과 올바른 본문으로 POST한다. overrides로 막힐 조건만 바꾼다. */
function post(overrides: InjectOptions = {}) {
  return app.inject({
    method: 'POST',
    url: URL,
    headers: { origin: ORIGIN },
    payload: { idToken: ID_TOKEN },
    ...overrides,
  })
}

describe('POST /auth/session', () => {
  it.each([
    ['Origin이 없으면', {}],
    ['허용 목록에 없는 Origin이면', { origin: 'https://evil.example.com' }],
  ])('L1: %s 403이고 토큰을 검증하지 않는다', async (_label, headers) => {
    const res = await post({ headers })

    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({ error: 'forbidden_origin' })
    expect(google.issuer.verifyIdToken).not.toHaveBeenCalled()
  })

  it.each([
    ['깨진 본문', '{'],
    ['상한을 넘는 본문', JSON.stringify({ idToken: 'x'.repeat(BODY_LIMIT) })],
  ])('L1이 L2보다 먼저다: Origin이 막히면 %s이어도 403이다', async (_label, payload) => {
    const res = await post({ headers: { 'content-type': 'application/json' }, payload })

    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({ error: 'forbidden_origin' })
  })

  it.each([
    ['idToken이 없으면', {}],
    ['idToken이 비면', { idToken: '' }],
    ['idToken이 문자열이 아니면', { idToken: 1 }],
    ['본문이 없으면', undefined],
  ])('L2: %s 400과 Fastify 기본 꼴의 본문이다', async (_label, payload) => {
    const res = await post({ payload })

    expect(res.statusCode).toBe(400)
    expect(res.json()).toMatchObject({ statusCode: 400, error: 'Bad Request' })
    expect(google.issuer.verifyIdToken).not.toHaveBeenCalled()
  })

  it('L2: JSON이 깨졌으면 400이다', async () => {
    const res = await post({
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      payload: '{',
    })
    expect(res.statusCode).toBe(400)
    expect(res.json()).toMatchObject({ statusCode: 400, error: 'Bad Request' })
  })

  it('L2: 본문이 16KiB면 받고 1바이트라도 넘으면 413이다', async () => {
    const overhead = JSON.stringify({ idToken: '' }).length
    const atLimit = await post({ payload: { idToken: 'x'.repeat(BODY_LIMIT - overhead) } })
    expect(atLimit.statusCode).toBe(204)

    const over = await post({ payload: { idToken: 'x'.repeat(BODY_LIMIT - overhead + 1) } })
    expect(over.statusCode).toBe(413)
    expect(over.json()).toMatchObject({ statusCode: 413, error: 'Payload Too Large' })
    expect(google.issuer.verifyIdToken).toHaveBeenCalledTimes(1)
  })

  it('L3: ID 토큰이 거부되면 401 invalid_token이다', async () => {
    google.issuer.verifyIdToken.mockResolvedValue(null)
    const res = await post()

    expect(res.statusCode).toBe(401)
    expect(res.json()).toEqual({ error: 'invalid_token' })
    expect(google.issuer.verifyIdToken).toHaveBeenCalledWith(ID_TOKEN)
    expect(google.issuer.createSessionCookie).not.toHaveBeenCalled()
  })

  it('L4: 로그인한 지 5분까지는 받고 넘으면 401 recent_sign_in_required다', async () => {
    const authTimeSec = NOW_MS / 1000 - 5 * 60
    google.issuer.verifyIdToken.mockResolvedValue({ ...FRESH_TOKEN, authTimeSec })
    expect((await post()).statusCode).toBe(204)

    google.now.mockReturnValue(NOW_MS + 1)
    const res = await post()
    expect(res.statusCode).toBe(401)
    expect(res.json()).toEqual({ error: 'recent_sign_in_required' })
    expect(google.issuer.createSessionCookie).toHaveBeenCalledTimes(1)
  })

  it('L4가 L5보다 먼저다', async () => {
    google.issuer.verifyIdToken.mockResolvedValue({
      ...FRESH_TOKEN,
      authTimeSec: NOW_MS / 1000 - 301,
      signInProvider: 'password',
    })
    expect((await post()).json()).toEqual({ error: 'recent_sign_in_required' })
  })

  it.each(['password', 'anonymous', 'custom', ''])(
    'L5: 제공자가 %j이면 401 invalid_token이다',
    async (signInProvider) => {
      google.issuer.verifyIdToken.mockResolvedValue({ ...FRESH_TOKEN, signInProvider })
      const res = await post()

      expect(res.statusCode).toBe(401)
      expect(res.json()).toEqual({ error: 'invalid_token' })
      expect(google.issuer.createSessionCookie).not.toHaveBeenCalled()
    },
  )

  it('L6: 같은 계정의 11번째는 429이고, 다른 계정은 되고, 1분 뒤 풀린다', async () => {
    for (let i = 0; i < 10; i += 1) expect((await post()).statusCode).toBe(204)

    const blocked = await post()
    expect(blocked.statusCode).toBe(429)
    expect(blocked.json()).toEqual({ error: 'too_many_requests' })
    expect(google.issuer.createSessionCookie).toHaveBeenCalledTimes(10)

    google.issuer.verifyIdToken.mockResolvedValueOnce({ ...FRESH_TOKEN, uid: 'uid-2' })
    expect((await post()).statusCode).toBe(204)

    google.now.mockReturnValue(NOW_MS + 60_000)
    expect((await post()).statusCode).toBe(204)
  })

  it('L5에서 막힌 시도는 발급 제한에 들지 않는다', async () => {
    google.issuer.verifyIdToken.mockResolvedValue({ ...FRESH_TOKEN, signInProvider: 'password' })
    for (let i = 0; i < 11; i += 1) expect((await post()).statusCode).toBe(401)

    google.issuer.verifyIdToken.mockResolvedValue(FRESH_TOKEN)
    expect((await post()).statusCode).toBe(204)
  })

  it('L6이 L7보다 먼저다: 정지된 계정도 11번째는 429다', async () => {
    google.findById.mockResolvedValue(accountOf('banned'))
    for (let i = 0; i < 10; i += 1) expect((await post()).statusCode).toBe(403)
    expect((await post()).statusCode).toBe(429)
  })

  it('L7: 정지된 계정이면 403 account_banned이고 쿠키를 만들지 않는다', async () => {
    google.findById.mockResolvedValue(accountOf('banned'))
    const res = await post()

    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({ error: 'account_banned' })
    expect(google.findById).toHaveBeenCalledWith(UID)
    expect(google.issuer.createSessionCookie).not.toHaveBeenCalled()
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it.each([
    ['정지되지 않은 계정', accountOf('active')],
    ['아직 문서가 없는 계정', null],
  ])('L8: %s이면 204와 14일짜리 세션 쿠키다', async (_label, account) => {
    google.findById.mockResolvedValue(account)
    const res = await post()

    expect(res.statusCode).toBe(204)
    expect(res.body).toBe('')
    expect(res.headers['set-cookie']).toBe(ISSUED_SET_COOKIE)
    expect(google.issuer.createSessionCookie).toHaveBeenCalledWith(ID_TOKEN, 1_209_600_000)
  })

  it('쿠키를 만드는 순간 토큰이 거부되면 401 invalid_token이다', async () => {
    google.issuer.createSessionCookie.mockResolvedValue(null)
    const res = await post()

    expect(res.statusCode).toBe(401)
    expect(res.json()).toEqual({ error: 'invalid_token' })
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it.each([
    ['ID 토큰 검증', () => google.issuer.verifyIdToken],
    ['계정 조회', () => google.findById],
    ['쿠키 생성', () => google.issuer.createSessionCookie],
  ])('%s이 던지면 500이다', async (_label, target) => {
    target().mockRejectedValue(new Error('장애'))
    const res = await post()

    expect(res.statusCode).toBe(500)
    expect(res.json()).toEqual({ error: 'internal_error' })
    expect(res.headers['set-cookie']).toBeUndefined()
  })
})

describe('GET /auth/session', () => {
  const LOGIN = { kind: 'google', ...WEB_CONFIG }

  it('쿠키가 없으면 검증을 부르지 않고 false와 로그인 방법을 준다', async () => {
    const validate = vi.spyOn(sessionAuth, 'validateSessionCookie')
    const res = await app.inject({ method: 'GET', url: URL, headers: { cookie: 'other=1' } })

    expect(res.statusCode).toBe(200)
    expect(authSessionResponseSchema.parse(res.json())).toEqual({
      authenticated: false,
      login: LOGIN,
    })
    // 스키마가 모르는 필드를 지우므로 원문도 본다.
    expect(res.json()).toEqual({ authenticated: false, login: LOGIN })
    expect(validate).not.toHaveBeenCalled()
  })

  it.each([
    ['무효면 false', null, false],
    ['유효하면 true', { accountId: UID }, true],
  ])('쿠키가 %s다(Origin은 보지 않는다)', async (_label, identity, authenticated) => {
    const validate = vi.spyOn(sessionAuth, 'validateSessionCookie').mockResolvedValue(identity)
    const res = await app.inject({
      method: 'GET',
      url: URL,
      headers: { cookie: '__session=cookie-value', origin: 'https://evil.example.com' },
    })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ authenticated, login: LOGIN })
    expect(validate).toHaveBeenCalledWith('cookie-value')
  })

  it('검증이 던지면 500이다', async () => {
    vi.spyOn(sessionAuth, 'validateSessionCookie').mockRejectedValue(new Error('장애'))
    const res = await app.inject({
      method: 'GET',
      url: URL,
      headers: { cookie: '__session=cookie-value' },
    })
    expect(res.statusCode).toBe(500)
    expect(res.json()).toEqual({ error: 'internal_error' })
  })
})

describe('DELETE /auth/session', () => {
  it.each([
    ['없어도', {}],
    ['무효여도', { cookie: '__session=garbage' }],
  ])('쿠키가 %s 검증 없이 204와 지우는 쿠키다', async (_label, cookie) => {
    const validate = vi.spyOn(sessionAuth, 'validateSessionCookie')
    const res = await app.inject({
      method: 'DELETE',
      url: URL,
      headers: { origin: ORIGIN, ...cookie },
    })

    expect(res.statusCode).toBe(204)
    expect(res.headers['set-cookie']).toBe(CLEARED_SET_COOKIE)
    expect(validate).not.toHaveBeenCalled()
  })

  it.each([
    ['없으면', {}],
    ['허용되지 않으면', { origin: 'https://evil.example.com' }],
  ])('Origin이 %s 403이고 쿠키를 건드리지 않는다', async (_label, headers) => {
    const res = await app.inject({ method: 'DELETE', url: URL, headers })

    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({ error: 'forbidden_origin' })
    expect(res.headers['set-cookie']).toBeUndefined()
  })
})

describe('개발용 로그인으로 뜬 서버', () => {
  let dev: FastifyInstance

  beforeEach(() => {
    dev = buildApp({ sessionAuth })
    registerSessionRoutes(dev, { kind: 'dev', sessionAuth })
  })

  afterEach(async () => {
    await dev.close()
  })

  it('POST는 허용된 Origin과 올바른 본문이어도 404다', async () => {
    const res = await dev.inject({
      method: 'POST',
      url: URL,
      headers: { origin: ORIGIN },
      payload: { idToken: ID_TOKEN },
    })
    expect(res.statusCode).toBe(404)
  })

  it('GET의 login은 dev뿐이다', async () => {
    const res = await dev.inject({ method: 'GET', url: URL })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ authenticated: false, login: { kind: 'dev' } })
  })

  it('DELETE의 쿠키에는 /dev/login처럼 Secure와 SameSite가 없다', async () => {
    const res = await dev.inject({ method: 'DELETE', url: URL, headers: { origin: ORIGIN } })
    expect(res.statusCode).toBe(204)
    expect(res.headers['set-cookie']).toBe(DEV_CLEARED_SET_COOKIE)
  })
})

describe('Cache-Control: no-store', () => {
  const allowed = { origin: ORIGIN }
  const withCookie = { cookie: '__session=cookie-value' }

  it.each<[number, 'GET' | 'DELETE' | 'POST', InjectOptions, () => void]>([
    [200, 'GET', {}, () => {}],
    [
      500,
      'GET',
      { headers: withCookie },
      () => vi.spyOn(sessionAuth, 'validateSessionCookie').mockRejectedValue(new Error('장애')),
    ],
    [204, 'DELETE', { headers: allowed }, () => {}],
    [403, 'DELETE', {}, () => {}],
    [204, 'POST', {}, () => {}],
    [400, 'POST', { payload: {} }, () => {}],
    [401, 'POST', {}, () => google.issuer.verifyIdToken.mockResolvedValue(null)],
    [403, 'POST', { headers: {} }, () => {}],
    [413, 'POST', { payload: { idToken: 'x'.repeat(BODY_LIMIT) } }, () => {}],
    [500, 'POST', {}, () => google.issuer.verifyIdToken.mockRejectedValue(new Error('장애'))],
  ])('%i %s', async (status, method, options, arrange) => {
    arrange()
    const res = await (method === 'POST'
      ? post(options)
      : app.inject({ method, url: URL, ...options }))

    expect(res.statusCode).toBe(status)
    expect(res.headers['cache-control']).toBe('no-store')
  })
})
