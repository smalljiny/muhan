import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { ZodError } from 'zod'
import type { Db } from 'mongodb'
import {
  objectSchemaV1,
  objectSchemaV2,
  type ObjectInstance,
  type ObjectInstanceV1,
  type ObjectOwner,
} from 'shared'
import { ObjectRepository, type ObjectRepositoryLogger } from './objectRepository.js'
import { DocumentNotFoundError } from './types.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../items/objectFixtures.testutil.js'

/** 승격 출처 템플릿 — objnum 100. 저장값과 구분되도록 type·value를 일부러 다르게 둔다. */
const TEMPLATE = makeObjectTemplate({
  objnum: 100,
  name: '롱소드',
  description: '날카로운 검',
  keys: ['검'],
  type: 1,
  value: 999,
  ndice: 2,
  sdice: 6,
})
const TEMPLATES = makeTemplateIndex([TEMPLATE])
/** 템플릿 인덱스에 없는 objnum. */
const MISSING_OBJNUM = 4242

/** 원시 v1 문서 — `insert`(v2 검증)를 거치지 않고 컬렉션에 직접 시드한다. */
function rawV1(overrides: Partial<ObjectInstanceV1> = {}): ObjectInstanceV1 {
  return {
    _id: 'v1-1',
    objnum: 100,
    type: 3,
    owner: { type: 'character', id: 'char-1' },
    slot: null,
    equipped: false,
    value: 50,
    shotscur: 7,
    schemaVersion: 1,
    ...overrides,
  }
}

/** 테스트용 유효 ObjectInstance 팩토리 — 스키마 shape를 정확히 만족한다. */
function makeObject(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ type: 3, ...overrides })
}

describe('ObjectRepository (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: ObjectRepository
  let warn: ReturnType<typeof vi.fn<ObjectRepositoryLogger['warn']>>

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_object_repo_test')
    db = harness.db
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('objects').deleteMany({})
    warn = vi.fn<ObjectRepositoryLogger['warn']>()
    repo = new ObjectRepository(db, TEMPLATES, { warn })
  })

  async function seedRaw(...docs: object[]): Promise<void> {
    await db.collection('objects').insertMany(docs.map((d) => ({ ...d })))
  }

  async function readRaw(id: string): Promise<unknown> {
    return db.collection('objects').findOne({ _id: id } as never)
  }

  it('insert 후 findById로 동일한 ObjectInstance를 되돌려준다(roundtrip)', async () => {
    const doc = makeObject()
    await repo.insert(doc)

    const found = await repo.findById(doc._id)
    expect(found).toEqual(doc)
  })

  it('존재하지 않는 id에 대해 findById는 null을 반환한다', async () => {
    const found = await repo.findById('does-not-exist')
    expect(found).toBeNull()
  })

  it('findByOwner는 소유자별로 아이템 집합을 분할한다', async () => {
    const charA1 = makeObject({ _id: 'a1', owner: { type: 'character', id: 'char-A' } })
    const charA2 = makeObject({ _id: 'a2', owner: { type: 'character', id: 'char-A' } })
    const charB = makeObject({ _id: 'b1', owner: { type: 'character', id: 'char-B' } })
    const bank = makeObject({ _id: 'k1', owner: { type: 'bank', id: 'bank-A' } })
    await repo.insert(charA1)
    await repo.insert(charA2)
    await repo.insert(charB)
    await repo.insert(bank)

    const ownedByCharA = await repo.findByOwner({ type: 'character', id: 'char-A' })
    // .sort()를 걸지 않는다 — findByOwner가 이미 _id 오름차순을 계약으로 보장하므로,
    // 여기서 재정렬하면 계약이 깨져도 이 테스트가 통과해 버린다.
    expect(ownedByCharA.map((o) => o._id)).toEqual(['a1', 'a2'])

    const ownedByBank = await repo.findByOwner({ type: 'bank', id: 'bank-A' })
    expect(ownedByBank.map((o) => o._id)).toEqual(['k1'])
  })

  /**
   * OQ2 결정성 — 서수는 플레이어가 관측하는 동작이므로 조회 순서가 계약이어야 한다.
   * Mongo 자연 순서는 계약이 아니라(문서 이동·재사용 공간에 따라 바뀔 수 있다) `_id` 오름차순으로
   * 고정한다. 오라클 이름 사전순과의 divergence는 `world/liveCharacterEntry.ts` 헤더가 담당한다.
   */
  it('findByOwner는 _id 오름차순으로 정렬된 결정적 순서를 반환한다', async () => {
    // 삽입 순서를 역순으로 둬 자연 순서와 정렬 결과가 갈리게 만든다(비-vacuous).
    await repo.insert(makeObject({ _id: 'c', owner: { type: 'character', id: 'char-A' } }))
    await repo.insert(makeObject({ _id: 'a', owner: { type: 'character', id: 'char-A' } }))
    await repo.insert(makeObject({ _id: 'b', owner: { type: 'character', id: 'char-A' } }))

    const found = await repo.findByOwner({ type: 'character', id: 'char-A' })

    expect(found.map((o) => o._id)).toEqual(['a', 'b', 'c'])
  })

  it('같은 소유자를 2회 조회하면 동일한 순서를 반환한다(OQ2 결정성)', async () => {
    await repo.insert(makeObject({ _id: 'z', owner: { type: 'character', id: 'char-A' } }))
    await repo.insert(makeObject({ _id: 'm', owner: { type: 'character', id: 'char-A' } }))
    await repo.insert(makeObject({ _id: 'k', owner: { type: 'character', id: 'char-A' } }))

    const first = await repo.findByOwner({ type: 'character', id: 'char-A' })
    const second = await repo.findByOwner({ type: 'character', id: 'char-A' })

    expect(second.map((o) => o._id)).toEqual(first.map((o) => o._id))
    expect(first.map((o) => o._id)).toEqual(['k', 'm', 'z'])
  })

  it('init() 후 owner.type + owner.id + _id를 덮는 인덱스가 존재한다', async () => {
    await repo.init()
    const indexes = await db.collection('objects').indexes()
    const hasOwnerIndex = indexes.some(
      (idx) =>
        idx.key['owner.type'] !== undefined &&
        idx.key['owner.id'] !== undefined &&
        idx.key['_id'] !== undefined,
    )
    expect(hasOwnerIndex).toBe(true)
  })

  it('init()은 구 owner 인덱스를 드롭하지 않는다 — 부팅 경로에 DDL을 두지 않는다', async () => {
    // 구 인덱스 구조가 남아 있는 DB(이미 이전 버전으로 init()을 돌린 상황)에서 init()을 돌려도
    // 기존 인덱스를 건드리지 않아야 한다. 롤링 배포 thrash·부팅 경로 컬렉션 락 차단이 근거다.
    await db.collection('objects').createIndex({ 'owner.type': 1, 'owner.id': 1 })

    await repo.init()

    const names = (await db.collection('objects').indexes()).map((idx) => idx.name)
    expect(names).toContain('owner.type_1_owner.id_1')
    expect(names).toContain('owner.type_1_owner.id_1__id_1')
  })

  it('init()은 멱등하다 — 반복 호출해도 createIndex가 그대로 성공한다', async () => {
    await repo.init()
    await expect(repo.init()).resolves.toBeUndefined()
  })

  it('잘못된 문서(type 범위 밖)는 경계 검증으로 거부한다', async () => {
    const invalid = makeObject({ type: 99 })
    await expect(repo.insert(invalid)).rejects.toThrow()
  })

  it('필수 필드 누락 문서는 경계 검증으로 거부한다', async () => {
    const { schemaVersion, ...partial } = makeObject()
    void schemaVersion
    await expect(repo.insert(partial as ObjectInstance)).rejects.toThrow()
  })

  it('updateById는 저장된 문서를 갱신한다', async () => {
    const doc = makeObject()
    await repo.insert(doc)

    await repo.updateById(doc._id, { equipped: true, shotscur: 5 })

    const found = await repo.findById(doc._id)
    expect(found?.equipped).toBe(true)
    expect(found?.shotscur).toBe(5)
  })

  it('updateById는 유효하지 않은 부분 패치(type 범위 밖)를 경계 검증으로 거부한다', async () => {
    const doc = makeObject()
    await repo.insert(doc)

    await expect(repo.updateById(doc._id, { type: 99 })).rejects.toThrow()
  })

  it('deleteById는 문서를 제거한다', async () => {
    const doc = makeObject()
    await repo.insert(doc)

    await repo.deleteById(doc._id)

    const found = await repo.findById(doc._id)
    expect(found).toBeNull()
  })

  it('존재하지 않는 id updateById는 DocumentNotFoundError를 던진다(silent lost write 방지)', async () => {
    await expect(repo.updateById('missing', { equipped: true })).rejects.toThrow(
      DocumentNotFoundError,
    )
  })

  it('빈 패치로 기존 문서를 updateById하면 던지지 않는다(멱등, matched=1)', async () => {
    const doc = makeObject()
    await repo.insert(doc)
    // 빈 $set은 matched=1, modified=0 — 성공으로 취급해야 한다(modifiedCount 함정 방어).
    await expect(repo.updateById(doc._id, {})).resolves.toBeUndefined()
  })

  it('존재하지 않는 id deleteById는 DocumentNotFoundError를 던진다', async () => {
    await expect(repo.deleteById('missing')).rejects.toThrow(DocumentNotFoundError)
  })

  describe('upsert·deleteIfExists — objects 저장 라우트 어댑터', () => {
    it('upsert는 문서가 없으면 만든다', async () => {
      const doc = makeObject({ _id: 'up-1' })

      await repo.upsert(doc)

      expect(await repo.findById('up-1')).toEqual(doc)
    })

    it('upsert는 같은 _id 문서를 통째로 교체한다', async () => {
      await repo.insert(makeObject({ _id: 'up-1', shotscur: 1 }))
      const next = makeObject({ _id: 'up-1', shotscur: 9, owner: { type: 'bank', id: 'b-1' } })

      await repo.upsert(next)

      expect(await repo.findById('up-1')).toEqual(next)
      expect(await db.collection('objects').countDocuments({ _id: 'up-1' } as never)).toBe(1)
    })

    it('upsert는 v2 검증에 실패한 문서를 쓰지 않고 던진다', async () => {
      await expect(repo.upsert(makeObject({ _id: 'up-bad', type: 99 }))).rejects.toThrow(ZodError)
      expect(await repo.findById('up-bad')).toBeNull()
    })

    it('upsert는 v1 원시 문서를 v2로 교체한다', async () => {
      await seedRaw(rawV1({ _id: 'v1-up' }))
      const next = makeObject({ _id: 'v1-up' })

      await repo.upsert(next)

      expect(await readRaw('v1-up')).toEqual(next)
    })

    it('deleteIfExists는 존재하는 문서를 지운다', async () => {
      await repo.insert(makeObject({ _id: 'del-1' }))

      await repo.deleteIfExists('del-1')

      expect(await repo.findById('del-1')).toBeNull()
    })

    it('deleteIfExists는 문서가 없어도 성공한다(멱등 — 미영속 삭제)', async () => {
      await expect(repo.deleteIfExists('missing')).resolves.toBeUndefined()
    })
  })
  describe('v1 읽기 경계 승격', () => {
    it.each<[string, ObjectOwner]>([
      ['character', { type: 'character', id: 'char-A' }],
      ['bank', { type: 'bank', id: 'bank-A' }],
    ])(
      '%s 소유 v1·v2 혼재 findByOwner가 _id 오름차순 v2 배열을 돌려준다',
      async (_label, owner) => {
        await seedRaw(
          rawV1({ _id: 'c', owner }),
          makeObject({ _id: 'b', owner }),
          rawV1({ _id: 'a', owner, type: 4, value: 12, shotscur: 3 }),
        )

        const found = await repo.findByOwner(owner)

        expect(found.map((o) => o._id)).toEqual(['a', 'b', 'c'])
        for (const doc of found) expect(objectSchemaV2.safeParse(doc).success).toBe(true)
        // 저장값 우선 — type·value·shotscur는 v1 문서 값, 나머지 속성은 템플릿에서 온다.
        expect(found[0]).toMatchObject({
          schemaVersion: 2,
          objnum: 100,
          type: 4,
          value: 12,
          shotscur: 3,
          name: '롱소드',
          description: '날카로운 검',
          ndice: 2,
          contains: [],
        })
        expect(warn).not.toHaveBeenCalled()
      },
    )

    it('템플릿 없는 v1 문서는 findByOwner에서 빠지고 warn 1건을 남긴다', async () => {
      const owner: ObjectOwner = { type: 'character', id: 'char-A' }
      await seedRaw(
        rawV1({ _id: 'a', owner }),
        rawV1({ _id: 'orphan', owner, objnum: MISSING_OBJNUM }),
        makeObject({ _id: 'z', owner }),
      )

      const found = await repo.findByOwner(owner)

      expect(found.map((o) => o._id)).toEqual(['a', 'z'])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]?.[0]).toEqual({ objectId: 'orphan', objnum: MISSING_OBJNUM })
    })

    it('findById는 v1 문서를 승격한 v2를 돌려준다', async () => {
      await seedRaw(rawV1())

      const found = await repo.findById('v1-1')

      expect(objectSchemaV2.safeParse(found).success).toBe(true)
      expect(found).toMatchObject({ _id: 'v1-1', type: 3, shotscur: 7, name: '롱소드' })
    })

    it('findById는 템플릿 없는 v1 문서에 null을 돌려주고 warn 1건을 남긴다', async () => {
      await seedRaw(rawV1({ _id: 'orphan', objnum: MISSING_OBJNUM }))

      const found = await repo.findById('orphan')

      expect(found).toBeNull()
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]?.[0]).toEqual({ objectId: 'orphan', objnum: MISSING_OBJNUM })
    })

    it('v1·v2 어느 스키마도 통과하지 못하는 문서는 던진다', async () => {
      await seedRaw({ _id: 'broken', schemaVersion: 1, owner: { type: 'character', id: 'char-1' } })

      await expect(repo.findById('broken')).rejects.toThrow(ZodError)
      await expect(repo.findByOwner({ type: 'character', id: 'char-1' })).rejects.toThrow(ZodError)
    })

    it('템플릿 필드가 v2 스키마에 어긋나면(flags 형식 위반) 승격 결과를 읽기 경계에서 ZodError로 거부한다', async () => {
      // 템플릿은 검증 없이 인덱스에 들어올 수 있다. 승격이 그 값을 그대로 옮기므로 v2 재검증이 마지막 방어선이다.
      const badTemplates = makeTemplateIndex([{ ...TEMPLATE, flags: 'not-hex' }])
      const badRepo = new ObjectRepository(db, badTemplates, { warn })
      await seedRaw(rawV1())

      await expect(badRepo.findById('v1-1')).rejects.toThrow(ZodError)
      await expect(badRepo.findByOwner({ type: 'character', id: 'char-1' })).rejects.toThrow(ZodError)
    })

    it('insert는 v1 문서를 거부한다(쓰기 검증은 v2)', async () => {
      await expect(repo.insert(rawV1() as unknown as ObjectInstance)).rejects.toThrow(ZodError)
      expect(await readRaw('v1-1')).toBeNull()
    })
  })

  describe('updateById 부분 갱신 — v1·v2 공통 필드·공통 값만', () => {
    it('원시 v1 문서에 owner patch를 하면 v1으로 남고 findById는 승격된 v2를 돌려준다', async () => {
      await seedRaw(rawV1())
      const bank: ObjectOwner = { type: 'bank', id: 'bank-1' }

      await repo.updateById('v1-1', { owner: bank })

      expect(objectSchemaV1.safeParse(await readRaw('v1-1')).success).toBe(true)
      const found = await repo.findById('v1-1')
      expect(found?.owner).toEqual(bank)
      expect(found?.schemaVersion).toBe(2)
    })

    it.each<[string, Record<string, unknown>]>([
      ['value: -1', { value: -1 }],
      ['schemaVersion: 2', { schemaVersion: 2 }],
      ['name', { name: 'x' }],
      ['contains', { contains: [] }],
    ])('원시 v1 문서에 %s patch는 ZodError이고 문서가 불변이다', async (_label, patch) => {
      await seedRaw(rawV1())
      const before = await readRaw('v1-1')

      await expect(
        repo.updateById('v1-1', patch as Parameters<ObjectRepository['updateById']>[1]),
      ).rejects.toThrow(ZodError)

      expect(await readRaw('v1-1')).toEqual(before)
    })

    it('v2 문서에 공통 필드 patch는 성공하고 v2로 남는다', async () => {
      await repo.insert(makeObject({ _id: 'v2-1' }))

      await repo.updateById('v2-1', {
        owner: { type: 'bank', id: 'bank-9' },
        slot: 3,
        equipped: true,
        value: 0,
        shotscur: 9,
      })

      const raw = await readRaw('v2-1')
      expect(objectSchemaV2.safeParse(raw).success).toBe(true)
      expect(raw).toMatchObject({
        owner: { type: 'bank', id: 'bank-9' },
        slot: 3,
        equipped: true,
        value: 0,
        shotscur: 9,
      })
    })
  })
})
