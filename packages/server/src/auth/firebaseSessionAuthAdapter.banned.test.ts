import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { FirebaseSessionAuthAdapter } from './firebaseSessionAuthAdapter.js'

describe('FirebaseSessionAuthAdapter — 정지된 계정', () => {
  let harness: MongoTestDb
  let accounts: AccountRepository
  let characters: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_firebase_banned_test')
    accounts = new AccountRepository(harness.db)
    const objects = new ObjectRepository(harness.db, makeTemplateIndex([]), { warn: vi.fn() })
    characters = new CharacterRepository(harness.db, objects)
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await harness.db.collection('accounts').deleteMany({})
  })

  /** 쿠키 값을 그대로 uid로 보는 verifier를 가진 어댑터. */
  function makeAdapter(): FirebaseSessionAuthAdapter {
    return new FirebaseSessionAuthAdapter(
      (cookie) => Promise.resolve({ uid: cookie }),
      accounts,
      characters,
    )
  }

  it('한 번 들어온 계정도 정지하면 같은 어댑터의 다음 검증이 null이고, 풀면 다시 들어온다', async () => {
    const adapter = makeAdapter()
    await expect(adapter.validateSessionCookie('uid-1')).resolves.toEqual({ accountId: 'uid-1' })

    await accounts.setStatus('uid-1', 'banned')
    await expect(adapter.validateSessionCookie('uid-1')).resolves.toBeNull()
    await expect(adapter.validateSessionCookie('uid-2')).resolves.toEqual({ accountId: 'uid-2' })

    await accounts.setStatus('uid-1', 'active')
    await expect(adapter.validateSessionCookie('uid-1')).resolves.toEqual({ accountId: 'uid-1' })
  })

  it('이미 정지된 계정은 새 어댑터의 첫 검증부터 null이고 정지가 풀리지 않는다', async () => {
    await accounts.upsert({ _id: 'uid-1' })
    await accounts.setStatus('uid-1', 'banned')

    await expect(makeAdapter().validateSessionCookie('uid-1')).resolves.toBeNull()
    expect((await accounts.findById('uid-1'))?.status).toBe('banned')
  })
})
