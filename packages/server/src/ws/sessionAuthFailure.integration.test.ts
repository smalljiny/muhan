import type { FastifyInstance } from 'fastify'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../app.js'
import { FirebaseSessionAuthAdapter } from '../auth/firebaseSessionAuthAdapter.js'
import type { SessionCookieVerifier } from '../auth/sessionCookieVerifier.js'
import { resetConfigForTests } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { DEFAULT_TEST_ORIGIN, injectAuthedWS } from './wsTestClient.testutil.js'

// 허용 Origin과 쿠키를 갖춰 Origin 게이트를 지나고, 쿠키 검증의 결과만 바꾼다.
describe('/game 업그레이드 — 검증 실패의 구분', () => {
  const ACCOUNT_ID = 'uid-1'
  const verifier = vi.fn<SessionCookieVerifier>()
  let harness: MongoTestDb
  let accounts: AccountRepository
  let characters: CharacterRepository
  let app: FastifyInstance
  let savedEnv: NodeJS.ProcessEnv

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_session_auth_failure_test')
    accounts = new AccountRepository(harness.db)
    const objects = new ObjectRepository(harness.db, makeTemplateIndex([]), { warn: vi.fn() })
    characters = new CharacterRepository(harness.db, objects)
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
    verifier.mockReset()
    verifier.mockResolvedValue({ uid: ACCOUNT_ID })
    app = buildApp({
      sessionAuth: new FirebaseSessionAuthAdapter(verifier, accounts, characters),
    })
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
    process.env = savedEnv
    resetConfigForTests()
  })

  /** 유효한 쿠키로 접속이 되는지 보고 닫는다. */
  async function expectConnects(): Promise<void> {
    const ws = await injectAuthedWS(app, { cookie: 'cookie' })
    expect(ws.readyState).toBe(ws.OPEN)
    ws.terminate()
  }

  it('검증이 던지면 401이 아니라 500이고, 같은 앱의 다음 접속은 성공한다', async () => {
    verifier.mockRejectedValueOnce(new Error('Firebase에 닿지 못함'))

    await expect(injectAuthedWS(app, { cookie: 'cookie' })).rejects.toThrow('500')
    expect(app.wsConnections.size).toBe(0)

    await expectConnects()
  })

  it('접속했던 계정을 정지하면 다음 접속은 401이다', async () => {
    await expectConnects()
    await accounts.setStatus(ACCOUNT_ID, 'banned')

    await expect(injectAuthedWS(app, { cookie: 'cookie' })).rejects.toThrow('401')
  })
})
