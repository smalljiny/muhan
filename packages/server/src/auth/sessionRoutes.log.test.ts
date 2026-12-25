import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetConfigForTests } from '../config/env.js'
import { handleHttpError } from '../httpErrorHandler.js'
import { createFirebaseIssuer, createFirebaseVerifier } from './firebaseVerifier.js'
import { InMemorySessionAuthAdapter } from './inMemorySessionAuthAdapter.js'
import { registerSessionRoutes } from './sessionRoutes.js'
import { makeGoogleLogin, NOW_MS } from './sessionRoutes.testutil.js'

const sdk = vi.hoisted(() => ({
  verifySessionCookie: vi.fn(),
  verifyIdToken: vi.fn(),
  createSessionCookie: vi.fn(),
}))

vi.mock('firebase-admin/app', () => ({
  applicationDefault: () => ({}),
  getApps: () => [],
  initializeApp: vi.fn(),
}))
vi.mock('firebase-admin/auth', () => ({ getAuth: () => sdk }))

const ORIGIN = 'https://game.example.com'
const URL = '/auth/session'
const EMAIL = 'player@example.com'

/** 페이로드가 읽히는 JWT 꼴의 값. signature로 값을 가른다. */
function jwtOf(signature: string): string {
  return `e30.${Buffer.from('{"sub":"uid-1"}').toString('base64url')}.${signature}`
}
const TOKEN = jwtOf('id-token-signature')
const COOKIE = jwtOf('cookie-signature')
const ISSUED = jwtOf('issued-signature')

/** firebase-admin이 던지는 꼴. 요청 본문은 cause에, 응답 본문은 httpResponse에 달린다. */
function sdkOutage(): Error {
  const data = JSON.stringify({ idToken: TOKEN, email: EMAIL, sessionCookie: COOKIE })
  const cause = Object.assign(new Error('Server responded with status 503.'), {
    response: { status: 503, config: { data } },
  })
  return Object.assign(new Error('장애 문구'), {
    code: 'auth/internal-error',
    cause,
    httpResponse: { status: 503, headers: {}, data },
  })
}

// buildApp에는 로거를 주입하는 인자가 없어 같은 라우트와 처리기를 건 앱에서 실제 출력을 본다.
describe('세션 라우트의 로그', () => {
  let app: FastifyInstance
  let output: string
  let savedEnv: NodeJS.ProcessEnv

  beforeEach(() => {
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = ORIGIN
    resetConfigForTests()
    output = ''
    const stream = {
      write: (line: string): void => {
        output += line
      },
    }
    app = Fastify({ logger: { level: 'trace', stream } })
    app.setErrorHandler(handleHttpError)

    const verifier = createFirebaseVerifier('test-project')
    const sessionAuth = new InMemorySessionAuthAdapter()
    vi.spyOn(sessionAuth, 'validateSessionCookie').mockImplementation(async (cookie) => {
      const verified = await verifier(cookie)
      return verified === null ? null : { accountId: verified.uid }
    })
    registerSessionRoutes(app, {
      ...makeGoogleLogin().login,
      issuer: createFirebaseIssuer('test-project'),
      sessionAuth,
    })

    sdk.verifySessionCookie.mockResolvedValue({ uid: 'uid-1', email: EMAIL })
    sdk.verifyIdToken.mockResolvedValue({
      uid: 'uid-1',
      email: EMAIL,
      auth_time: NOW_MS / 1000,
      firebase: { sign_in_provider: 'google.com' },
    })
    sdk.createSessionCookie.mockResolvedValue(ISSUED)
  })

  afterEach(async () => {
    await app.close()
    vi.resetAllMocks()
    process.env = savedEnv
    resetConfigForTests()
  })

  function request(method: 'GET' | 'POST' | 'DELETE', payload?: string | object) {
    return app.inject({
      method,
      url: URL,
      headers: {
        origin: ORIGIN,
        cookie: `__session=${COOKIE}`,
        ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
      },
      payload,
    })
  }

  function expectNoSecrets(): void {
    // 로그가 실제로 잡혔는지 먼저 본다.
    expect(output).toContain(URL)
    for (const secret of [TOKEN, COOKIE, ISSUED, 'signature', EMAIL]) {
      expect(output).not.toContain(secret)
    }
  }

  it('성공한 세 요청의 로그에 토큰, 쿠키, 이메일이 없다', async () => {
    expect((await request('GET')).statusCode).toBe(200)
    expect((await request('POST', { idToken: TOKEN })).statusCode).toBe(204)
    expect((await request('DELETE')).statusCode).toBe(204)
    expectNoSecrets()
  })

  it.each([
    ['깨진 JSON', `{"idToken":"${TOKEN}"`, 400],
    ['JSON이 아닌 본문', TOKEN, 400],
    ['스키마에 맞지 않는 본문', { token: TOKEN }, 400],
    ['너무 큰 본문', { idToken: TOKEN.repeat(500) }, 413],
  ])('%s의 로그에도 없다', async (_label, payload, status) => {
    expect((await request('POST', payload)).statusCode).toBe(status)
    expectNoSecrets()
  })

  it.each([
    ['ID 토큰 검증', 'POST', sdk.verifyIdToken],
    ['쿠키 생성', 'POST', sdk.createSessionCookie],
    ['쿠키 검증', 'GET', sdk.verifySessionCookie],
  ] as const)('%s의 장애는 코드와 문구만 남긴다', async (_label, method, call) => {
    call.mockRejectedValue(sdkOutage())
    const res = await request(method, method === 'POST' ? { idToken: TOKEN } : undefined)

    expect(res.statusCode).toBe(500)
    expect(output).toContain('auth/internal-error')
    expect(output).toContain('장애 문구')
    expectNoSecrets()
  })
})
