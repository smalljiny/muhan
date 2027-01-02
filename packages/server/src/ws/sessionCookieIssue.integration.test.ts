import type { FastifyInstance } from 'fastify'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../app.js'
import { FirebaseSessionAuthAdapter } from '../auth/firebaseSessionAuthAdapter.js'
import type { SessionCookieVerifier } from '../auth/sessionCookieVerifier.js'
import { registerSessionRoutes } from '../auth/sessionRoutes.js'
import { ID_TOKEN, ISSUED_COOKIE, makeGoogleLogin, UID } from '../auth/sessionRoutes.testutil.js'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { GAME_SOCKET_PATH } from './plugin.js'
import { DEFAULT_TEST_ORIGIN } from './wsTestClient.testutil.js'

// 발급부터 접속까지 실 어댑터와 실 저장소로 관통한다. Firebase만 가짜다.
describe('발급한 세션 쿠키', () => {
  // 발급된 값만 유효하다.
  const verifier: SessionCookieVerifier = (cookie) =>
    Promise.resolve(cookie === ISSUED_COOKIE ? { uid: UID } : null)
  let harness: MongoTestDb
  let accounts: AccountRepository
  let app: FastifyInstance
  let savedEnv: NodeJS.ProcessEnv

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_session_cookie_issue_test')
    accounts = new AccountRepository(harness.db)
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    savedEnv = { ...process.env }
    process.env.MONGODB_URI = 'mongodb://localhost:27017'
    process.env.WS_ALLOWED_ORIGINS = DEFAULT_TEST_ORIGIN
    resetConfigForTests()
    await harness.db.collection('accounts').deleteMany({})
    const objects = new ObjectRepository(harness.db, makeTemplateIndex([]), { warn: vi.fn() })
    const characters = new CharacterRepository(harness.db, objects)
    const sessionAuth = new FirebaseSessionAuthAdapter(verifier, accounts, characters)
    app = buildApp({ sessionAuth })
    registerSessionRoutes(app, { ...makeGoogleLogin().login, accounts, sessionAuth })
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
    process.env = savedEnv
    resetConfigForTests()
  })

  function signIn() {
    return app.inject({
      method: 'POST',
      url: '/auth/session',
      headers: { origin: DEFAULT_TEST_ORIGIN },
      payload: { idToken: ID_TOKEN },
    })
  }

  it('그 쿠키로 /game 업그레이드가 통과하고 GET이 true다', async () => {
    const issued = await signIn()
    expect(issued.statusCode).toBe(204)
    // 브라우저처럼 첫 `;` 앞의 이름=값만 돌려보낸다.
    const cookie = String(issued.headers['set-cookie']).split(';')[0] ?? ''

    const ws = await app.injectWS(GAME_SOCKET_PATH, {
      headers: { origin: DEFAULT_TEST_ORIGIN, cookie },
    })
    expect(ws.readyState).toBe(ws.OPEN)
    ws.terminate()

    const session = await app.inject({ method: 'GET', url: '/auth/session', headers: { cookie } })
    expect(session.json()).toMatchObject({ authenticated: true })
  })

  it.each([
    ['하위 도메인도 심을 수 있는 이름이면', `__session=${ISSUED_COOKIE}`, false],
    ['그 이름이 앞에 섞여 있으면', `__session=other; __Host-session=${ISSUED_COOKIE}`, true],
  ])('쿠키가 %s 발급한 이름의 값만 본다', async (_name, cookie, accepted) => {
    const session = await app.inject({ method: 'GET', url: '/auth/session', headers: { cookie } })
    expect(session.json()).toMatchObject({ authenticated: accepted })

    const upgrade = app.injectWS(GAME_SOCKET_PATH, {
      headers: { origin: DEFAULT_TEST_ORIGIN, cookie },
    })
    if (accepted) (await upgrade).terminate()
    else await expect(upgrade).rejects.toThrow('401')
  })

  it('저장소에서 정지된 계정에는 발급하지 않고, 계정 문서가 없으면 발급한다', async () => {
    expect((await signIn()).statusCode).toBe(204)

    await accounts.upsert({ _id: UID })
    await accounts.setStatus(UID, 'banned')
    const res = await signIn()
    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({ error: 'account_banned' })
  })
})
