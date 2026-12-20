import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db, Filter } from 'mongodb'
import type { BankAccount, ObjectInstance } from 'shared'
import { BANK_ACCOUNT_SCHEMA_VERSION, BankRepository } from './bankRepository.js'
import { ObjectRepository } from './objectRepository.js'
import { DocumentNotFoundError } from './types.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'

/** 테스트용 유효 BankAccount 팩토리. */
function makeBank(overrides: Partial<BankAccount> = {}): BankAccount {
  return {
    _id: 'bank-1',
    owner: 'char-1',
    gold: 1000,
    schemaVersion: 1,
    ...overrides,
  }
}

/** 테스트용 유효 ObjectInstance 팩토리. */
function makeObject(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ type: 3, owner: { type: 'bank', id: 'bank-1' }, ...overrides })
}

describe('BankRepository (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let objects: ObjectRepository
  let repo: BankRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_bank_repo_test')
    db = harness.db
    objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    repo = new BankRepository(db, objects)
    await objects.init()
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('bankAccounts').deleteMany({})
    await db.collection('objects').deleteMany({})
  })

  it('insert 후 findById로 동일한 BankAccount를 되돌려준다(roundtrip)', async () => {
    const doc = makeBank()
    await repo.insert(doc)

    const found = await repo.findById(doc._id)
    expect(found).toEqual(doc)
  })

  it('존재하지 않는 id에 대해 findById는 null을 반환한다', async () => {
    const found = await repo.findById('does-not-exist')
    expect(found).toBeNull()
  })

  it('updateById는 저장된 문서를 갱신한다', async () => {
    const doc = makeBank()
    await repo.insert(doc)

    await repo.updateById(doc._id, { gold: 2000 })

    const found = await repo.findById(doc._id)
    expect(found?.gold).toBe(2000)
  })

  it('deleteById는 문서를 제거한다', async () => {
    const doc = makeBank()
    await repo.insert(doc)

    await repo.deleteById(doc._id)

    const found = await repo.findById(doc._id)
    expect(found).toBeNull()
  })

  it('hydrateHoldings는 은행 계좌가 보관한 아이템만 반환한다', async () => {
    const bank = makeBank({ _id: 'bank-A', owner: 'char-A' })
    await repo.insert(bank)

    // 은행 보관 아이템의 owner.id 관례: 은행 계좌의 _id(bankAccountId).
    const held1 = makeObject({ _id: 'o1', owner: { type: 'bank', id: 'bank-A' } })
    const held2 = makeObject({ _id: 'o2', owner: { type: 'bank', id: 'bank-A' } })
    const otherBank = makeObject({ _id: 'o3', owner: { type: 'bank', id: 'bank-B' } })
    const charOwned = makeObject({ _id: 'o4', owner: { type: 'character', id: 'char-A' } })
    await objects.insert(held1)
    await objects.insert(held2)
    await objects.insert(otherBank)
    await objects.insert(charOwned)

    const holdings = await repo.hydrateHoldings('bank-A')
    expect(holdings.map((o) => o._id).sort()).toEqual(['o1', 'o2'])
  })

  it('은행 계좌 문서에는 권한 holdings 배열이 저장되지 않는다', async () => {
    const doc = makeBank()
    await repo.insert(doc)

    const raw = await db.collection<BankAccount>('bankAccounts').findOne({ _id: doc._id } as Filter<BankAccount>)
    expect(raw).not.toBeNull()
    expect(raw).not.toHaveProperty('holdings')
    expect(raw).not.toHaveProperty('items')
  })

  it('owner unique 인덱스: 같은 owner의 두 번째 계좌 insert는 거부된다', async () => {
    // _id는 다르게, owner만 동일하게 — 실패가 owner 인덱스에서 나야 한다.
    await repo.insert(makeBank({ _id: 'bank-x', owner: 'char-dup' }))
    await expect(repo.insert(makeBank({ _id: 'bank-y', owner: 'char-dup' }))).rejects.toThrow()
  })

  // === Gold-integrity guard (불변식 6) — 스키마 경계(gold: int 0..300_000_000) ===

  it('insert: gold 음수는 거부된다', async () => {
    await expect(repo.insert(makeBank({ _id: 'bank-neg', gold: -1 }))).rejects.toThrow()
  })

  it('insert: gold 상한 초과(300_000_001)는 거부된다', async () => {
    await expect(repo.insert(makeBank({ _id: 'bank-over', gold: 300_000_001 }))).rejects.toThrow()
  })

  it('updateById: gold 음수(-1)는 거부된다', async () => {
    await repo.insert(makeBank())
    await expect(repo.updateById('bank-1', { gold: -1 })).rejects.toThrow()
  })

  it('updateById: gold 상한 초과(300_000_001)는 거부된다', async () => {
    await repo.insert(makeBank())
    await expect(repo.updateById('bank-1', { gold: 300_000_001 })).rejects.toThrow()
  })

  it('경계값 gold 0과 300_000_000은 허용된다', async () => {
    await repo.insert(makeBank({ _id: 'bank-lo', owner: 'c-lo', gold: 0 }))
    await repo.insert(makeBank({ _id: 'bank-hi', owner: 'c-hi', gold: 300_000_000 }))

    expect((await repo.findById('bank-lo'))?.gold).toBe(0)
    expect((await repo.findById('bank-hi'))?.gold).toBe(300_000_000)
  })

  it('존재하지 않는 계좌 updateById는 DocumentNotFoundError를 던진다(silent lost write 방지)', async () => {
    await expect(repo.updateById('missing', { gold: 10 })).rejects.toThrow(DocumentNotFoundError)
  })

  it('존재하지 않는 계좌 deleteById는 DocumentNotFoundError를 던진다', async () => {
    await expect(repo.deleteById('missing')).rejects.toThrow(DocumentNotFoundError)
  })

  // === 계좌 해석(스펙 §3.4, D6) — owner 조회와 멱등 지연 생성 ===

  describe('findByOwner', () => {
    it('계좌가 없으면 null을 반환한다', async () => {
      expect(await repo.findByOwner('char-none')).toBeNull()
    })

    it('계좌가 있으면 스키마를 통과한 문서를 반환한다', async () => {
      const doc = makeBank({ _id: 'bank-o', owner: 'char-o', gold: 77 })
      await repo.insert(doc)

      expect(await repo.findByOwner('char-o')).toEqual(doc)
    })

    it('다른 캐릭터의 계좌는 돌려주지 않는다', async () => {
      await repo.insert(makeBank({ _id: 'bank-p', owner: 'char-p' }))

      expect(await repo.findByOwner('char-q')).toBeNull()
    })
  })

  describe('ensureForOwner', () => {
    it('처음 호출은 gold 0·_id=newId·현재 schemaVersion인 계좌를 만들고 created=true다', async () => {
      const result = await repo.ensureForOwner('char-new', 'bank-new')

      expect(result.created).toBe(true)
      expect(result.account).toEqual({
        _id: 'bank-new',
        owner: 'char-new',
        gold: 0,
        schemaVersion: BANK_ACCOUNT_SCHEMA_VERSION,
      })
      expect(await repo.findByOwner('char-new')).toEqual(result.account)
    })

    it('두 번째 호출은 다른 newId를 줘도 created=false이고 첫 문서를 돌려준다(멱등)', async () => {
      const first = await repo.ensureForOwner('char-idem', 'bank-first')
      const second = await repo.ensureForOwner('char-idem', 'bank-second')

      expect(second.created).toBe(false)
      expect(second.account).toEqual(first.account)
      expect(await db.collection('bankAccounts').countDocuments({ owner: 'char-idem' })).toBe(1)
    })

    it('이미 있는 계좌의 gold를 건드리지 않는다', async () => {
      await repo.insert(makeBank({ _id: 'bank-rich', owner: 'char-rich', gold: 5000 }))

      const result = await repo.ensureForOwner('char-rich', 'bank-other')

      expect(result).toEqual({
        account: { _id: 'bank-rich', owner: 'char-rich', gold: 5000, schemaVersion: 1 },
        created: false,
      })
    })

    it('동시 두 호출은 문서 1건만 만들고 같은 계좌를 돌려주며 created는 하나만 true다', async () => {
      const [a, b] = await Promise.all([
        repo.ensureForOwner('char-race', 'bank-race-a'),
        repo.ensureForOwner('char-race', 'bank-race-b'),
      ])

      expect(await db.collection('bankAccounts').countDocuments({ owner: 'char-race' })).toBe(1)
      expect(a.account._id).toBe(b.account._id)
      expect([a.created, b.created].filter(Boolean)).toHaveLength(1)
    })

    it('중복 키 오류(11000)는 한 번 재조회로 흡수한다', async () => {
      // upsert 경합을 결정적으로 재현한다 — 첫 findOneAndUpdate가 중복 키로 실패하는 사이 다른 쪽이 문서를 넣었다.
      await repo.insert(makeBank({ _id: 'bank-winner', owner: 'char-dupkey', gold: 0 }))
      const collection = db.collection('bankAccounts')
      const dupErr = Object.assign(new Error('E11000 duplicate key error'), { code: 11000 })
      const spy = vi
        .spyOn(Object.getPrototypeOf(collection), 'findOneAndUpdate')
        .mockRejectedValueOnce(dupErr)
      try {
        const result = await repo.ensureForOwner('char-dupkey', 'bank-loser')
        expect(result).toEqual({
          account: { _id: 'bank-winner', owner: 'char-dupkey', gold: 0, schemaVersion: 1 },
          created: false,
        })
      } finally {
        spy.mockRestore()
      }
    })

    it('중복 키가 아닌 오류는 그대로 던진다', async () => {
      const collection = db.collection('bankAccounts')
      const boom = Object.assign(new Error('boom'), { code: 2 })
      const spy = vi
        .spyOn(Object.getPrototypeOf(collection), 'findOneAndUpdate')
        .mockRejectedValueOnce(boom)
      try {
        await expect(repo.ensureForOwner('char-boom', 'bank-boom')).rejects.toThrow('boom')
      } finally {
        spy.mockRestore()
      }
    })

    it('빈 newId는 쓰기 전에 throw하고 문서를 만들지 않는다', async () => {
      await expect(repo.ensureForOwner('char-bad', '')).rejects.toThrow()
      expect(await db.collection('bankAccounts').countDocuments({})).toBe(0)
    })

    it('빈 owner는 쓰기 전에 throw하고 문서를 만들지 않는다', async () => {
      await expect(repo.ensureForOwner('', 'bank-bad')).rejects.toThrow()
      expect(await db.collection('bankAccounts').countDocuments({})).toBe(0)
    })
  })
})
