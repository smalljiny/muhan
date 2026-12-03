import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import { objectSchemaV1, type BankAccount, type ObjectInstance, type ObjectInstanceV1 } from 'shared'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { BankRepository } from '../repo/bankRepository.js'
import { DocumentNotFoundError } from '../repo/types.js'
import { BankItemService, BankSlotFullError, BANK_SLOT_LIMIT } from './bankItemService.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../items/objectFixtures.testutil.js'

/** 승격 가능한 템플릿 objnum(픽스처 기본값)과 인덱스에 없는 objnum. */
const KNOWN_OBJNUM = 100
const MISSING_OBJNUM = 4242

/** 원시 v1 문서 — 저장소 insert(v2 검증)를 거치지 않고 컬렉션에 직접 시드한다. */
function rawV1(overrides: Partial<ObjectInstanceV1> = {}): ObjectInstanceV1 {
  return {
    _id: 'v1-obj',
    objnum: KNOWN_OBJNUM,
    type: 3,
    owner: { type: 'character', id: 'char-1' },
    slot: null,
    equipped: false,
    value: 50,
    shotscur: 0,
    schemaVersion: 1,
    ...overrides,
  }
}

/**
 * 은행 아이템 보관/인출 통합 테스트 — 실제 인메모리 Mongo + 실제 저장소로 owner 재지정
 * 왕복과 slot 경계(199 성공 / 200 거부)를 검증한다. holdings는 owner 역참조로 파생되므로
 * bankAccount 문서에 items[]를 쓰지 않음을 findByOwner 조회로 확인한다.
 */

/** 테스트용 유효 ObjectInstance 팩토리. */
function makeObject(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ type: 3, ...overrides })
}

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

describe('BankItemService (integration, real db)', () => {
  let harness: MongoTestDb
  let db: Db
  let objects: ObjectRepository
  let banks: BankRepository
  let service: BankItemService

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_bank_item_test')
    db = harness.db
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('objects').deleteMany({})
    await db.collection('bankAccounts').deleteMany({})
    objects = new ObjectRepository(
      db,
      makeTemplateIndex([makeObjectTemplate({ objnum: KNOWN_OBJNUM })]),
      { warn: vi.fn() },
    )
    banks = new BankRepository(db, objects)
    service = new BankItemService(objects, banks)
  })

  it('보관→인출 왕복: owner가 character→bank→character로 재지정된다', async () => {
    await objects.insert(makeObject({ owner: { type: 'character', id: 'char-1' } }))
    await banks.insert(makeBank())

    await service.bankStore({ objectId: 'obj-1', bankAccountId: 'bank-1', characterId: 'char-1', isContainer: false })
    const stored = await objects.findById('obj-1')
    expect(stored?.owner).toEqual({ type: 'bank', id: 'bank-1' })

    await service.bankWithdraw({ objectId: 'obj-1', bankAccountId: 'bank-1', characterId: 'char-1' })
    const withdrawn = await objects.findById('obj-1')
    expect(withdrawn?.owner).toEqual({ type: 'character', id: 'char-1' })
  })

  it('보관은 bankAccount 문서에 items[]를 쓰지 않고 owner 역참조로만 파생된다', async () => {
    await objects.insert(makeObject({ owner: { type: 'character', id: 'char-1' } }))
    await banks.insert(makeBank())

    await service.bankStore({ objectId: 'obj-1', bankAccountId: 'bank-1', characterId: 'char-1', isContainer: false })

    const holdings = await banks.hydrateHoldings('bank-1')
    expect(holdings.map((h) => h._id)).toEqual(['obj-1'])
    const bankDoc = await db.collection<BankAccount>('bankAccounts').findOne({ _id: 'bank-1' })
    expect(bankDoc).not.toHaveProperty('items')
  })

  it('slot 경계: 이미 199개 보관 상태면 200번째 보관은 성공한다', async () => {
    for (let i = 0; i < BANK_SLOT_LIMIT - 1; i++) {
      await objects.insert(makeObject({ _id: `held-${i}`, owner: { type: 'bank', id: 'bank-1' } }))
    }
    await objects.insert(makeObject({ _id: 'obj-1', owner: { type: 'character', id: 'char-1' } }))
    await banks.insert(makeBank())

    await service.bankStore({ objectId: 'obj-1', bankAccountId: 'bank-1', characterId: 'char-1', isContainer: false })

    const holdings = await banks.hydrateHoldings('bank-1')
    expect(holdings).toHaveLength(BANK_SLOT_LIMIT)
  })

  it('slot 경계: 이미 200개 보관 상태면 보관은 BankSlotFullError로 거부된다', async () => {
    for (let i = 0; i < BANK_SLOT_LIMIT; i++) {
      await objects.insert(makeObject({ _id: `held-${i}`, owner: { type: 'bank', id: 'bank-1' } }))
    }
    await objects.insert(makeObject({ _id: 'obj-1', owner: { type: 'character', id: 'char-1' } }))
    await banks.insert(makeBank())

    await expect(
      service.bankStore({ objectId: 'obj-1', bankAccountId: 'bank-1', characterId: 'char-1', isContainer: false }),
    ).rejects.toThrow(BankSlotFullError)

    // 거부되었으므로 obj-1은 여전히 character 소유다.
    const stored = await objects.findById('obj-1')
    expect(stored?.owner).toEqual({ type: 'character', id: 'char-1' })
  })

  describe('v1 문서 — 저장소 읽기 경계 승격', () => {
    async function readRaw(id: string): Promise<unknown> {
      return db.collection('objects').findOne({ _id: id } as never)
    }

    it('승격 가능한 v1 문서는 보관·인출되고 원시 문서는 v1으로 남는다', async () => {
      await db.collection('objects').insertOne({ ...rawV1() } as never)
      await banks.insert(makeBank())

      await service.bankStore({ objectId: 'v1-obj', bankAccountId: 'bank-1', characterId: 'char-1', isContainer: false })
      expect(objectSchemaV1.safeParse(await readRaw('v1-obj')).success).toBe(true)
      expect((await objects.findById('v1-obj'))?.owner).toEqual({ type: 'bank', id: 'bank-1' })

      await service.bankWithdraw({ objectId: 'v1-obj', bankAccountId: 'bank-1', characterId: 'char-1' })
      expect(objectSchemaV1.safeParse(await readRaw('v1-obj')).success).toBe(true)
      expect((await objects.findById('v1-obj'))?.owner).toEqual({ type: 'character', id: 'char-1' })
    })

    it('템플릿 없는 v1 문서 보관은 DocumentNotFoundError이고 원시 문서가 불변이다', async () => {
      await db.collection('objects').insertOne({ ...rawV1({ objnum: MISSING_OBJNUM }) } as never)
      await banks.insert(makeBank())
      const before = await readRaw('v1-obj')

      await expect(
        service.bankStore({ objectId: 'v1-obj', bankAccountId: 'bank-1', characterId: 'char-1', isContainer: false }),
      ).rejects.toThrow(new DocumentNotFoundError('objects', 'v1-obj'))

      expect(await readRaw('v1-obj')).toEqual(before)
    })

    it('템플릿 없는 v1 문서 인출은 DocumentNotFoundError이고 원시 문서가 불변이다', async () => {
      await db
        .collection('objects')
        .insertOne({ ...rawV1({ objnum: MISSING_OBJNUM, owner: { type: 'bank', id: 'bank-1' } }) } as never)
      await banks.insert(makeBank())
      const before = await readRaw('v1-obj')

      await expect(
        service.bankWithdraw({ objectId: 'v1-obj', bankAccountId: 'bank-1', characterId: 'char-1' }),
      ).rejects.toThrow(new DocumentNotFoundError('objects', 'v1-obj'))

      expect(await readRaw('v1-obj')).toEqual(before)
    })
  })
})
