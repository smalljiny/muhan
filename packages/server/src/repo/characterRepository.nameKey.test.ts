import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import type { Character } from 'shared'
import { CharacterRepository } from './characterRepository.js'
import { ObjectRepository } from './objectRepository.js'
import { DuplicateCharacterNameError } from './types.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'

type RawCharacterDoc = { _id: string } & Record<string, unknown>

const named = (name: string, overrides: Partial<Character> = {}): Character =>
  makeCharacter({ _id: `c-${name}`, name, ...overrides })

describe('CharacterRepository 접은 이름 유일성 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: CharacterRepository

  const openRepo = (target: Db): CharacterRepository =>
    new CharacterRepository(
      target,
      new ObjectRepository(target, makeTemplateIndex([]), { warn: vi.fn() }),
    )
  const raw = (target: Db = db) => target.collection<RawCharacterDoc>('characters')

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_name_key_test')
    db = harness.db
    repo = openRepo(db)
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await raw().deleteMany({})
  })

  describe.each([
    { existing: '새 문서', seed: () => repo.insert(named('Kim')) },
    // 이 변경 전에 만든 캐릭터는 nameKey가 없다.
    { existing: '키 없는 문서', seed: () => raw().insertOne(named('Kim')) },
    {
      existing: '삭제된 새 문서',
      seed: async () => {
        await repo.insert(named('Kim'))
        await repo.softDelete('c-Kim')
      },
    },
    {
      existing: '삭제된 키 없는 문서',
      seed: () => raw().insertOne(named('Kim', { status: 'deleted', deletedAt: new Date() })),
    },
  ])('Kim이 $existing로 있으면', ({ seed }) => {
    it.each(['Kim', 'kim', 'KIM'])('%s 삽입을 거부한다', async (name) => {
      await seed()

      expect(await repo.isNameTaken(name)).toBe(true)
      await expect(repo.insert(named(name, { _id: 'c-new' }))).rejects.toBeInstanceOf(
        DuplicateCharacterNameError,
      )
      expect(await raw().countDocuments()).toBe(1)
    })

    it('다른 이름은 막지 않는다', async () => {
      await seed()

      expect(await repo.isNameTaken('Kin')).toBe(false)
      await repo.insert(named('Kin'))
      expect(await raw().countDocuments()).toBe(2)
    })
  })

  it('Kim과 kim을 동시에 넣으면 하나만 성공한다', async () => {
    const results = await Promise.allSettled([repo.insert(named('Kim')), repo.insert(named('kim'))])

    const rejected = results.filter((result) => result.status === 'rejected')
    expect(rejected).toHaveLength(1)
    expect(rejected[0]?.reason).toBeInstanceOf(DuplicateCharacterNameError)
    expect(await raw().countDocuments()).toBe(1)
  })

  it('조회를 둘 다 통과해도 nameKey 인덱스가 둘째 삽입을 막는다', async () => {
    await raw().insertOne({ ...named('Kim'), nameKey: 'kim' })

    await expect(raw().insertOne({ ...named('kim'), nameKey: 'kim' })).rejects.toMatchObject({
      code: 11000,
      keyPattern: { nameKey: 1 },
    })
    await expect(repo.insert(named('kim'))).rejects.toBeInstanceOf(DuplicateCharacterNameError)
  })

  it('이미 겹친 키 없는 문서가 있어도 init()이 성공하고 문서를 바꾸지 않는다', async () => {
    // 인덱스가 하나도 없는 컬렉션에서 시작하려고 DB를 따로 쓴다.
    const legacyDb = harness.client.db('muhan_character_name_key_legacy_test')
    const legacyRepo = openRepo(legacyDb)
    const twins = [named('Kim'), named('kim')]
    // 이 변경 전에 만든 캐릭터
    await raw(legacyDb).insertMany(twins)

    await legacyRepo.init()
    await legacyRepo.init()

    expect(await raw(legacyDb).find().sort({ _id: 1 }).toArray()).toEqual(twins)
    expect(await legacyRepo.findById('c-Kim')).toEqual(twins[0])
    expect(await legacyRepo.findById('c-kim')).toEqual(twins[1])
    await expect(legacyRepo.insert(named('KIM'))).rejects.toBeInstanceOf(
      DuplicateCharacterNameError,
    )
  })

  describe.each([
    ['Ｋim', 'Kim'],
    ['Kim', 'Ｋim'],
  ])('%s 다음 %s', (first, second) => {
    it.each([
      { existing: '새 문서', seed: (doc: Character) => repo.insert(doc) },
      // 이 변경 전에 만든 캐릭터
      { existing: '키 없는 문서', seed: (doc: Character) => raw().insertOne(doc) },
    ])('먼저 있는 쪽이 $existing여도 함께 만들어진다', async ({ seed }) => {
      await seed(named(first))

      expect(await repo.isNameTaken(second)).toBe(false)
      await repo.insert(named(second))
      expect(await raw().countDocuments()).toBe(2)
    })
  })

  it('한글 이름은 완전히 같을 때만 거부한다', async () => {
    await repo.insert(named('철수'))

    await repo.insert(named('철수야'))
    await expect(repo.insert(named('철수', { _id: 'c-new' }))).rejects.toBeInstanceOf(
      DuplicateCharacterNameError,
    )
  })

  it('nameKey는 조회 결과에 없고 갱신·삭제 뒤에도 문서에 남는다', async () => {
    const kim = named('Kim')
    await repo.insert(kim)

    expect(await repo.findById(kim._id)).toStrictEqual(kim)
    expect(await repo.findByAccount(kim.accountId)).toStrictEqual([kim])

    await repo.updateById(kim._id, { gold: 7 })
    await repo.softDelete(kim._id)
    expect(await raw().findOne({ _id: kim._id })).toMatchObject({
      name: 'Kim',
      nameKey: 'kim',
      gold: 7,
      status: 'deleted',
    })
  })

  it('_id 중복은 이름 오류로 바꾸지 않는다', async () => {
    await repo.insert(named('Kim', { _id: 'c-same' }))

    await expect(repo.insert(named('Lee', { _id: 'c-same' }))).rejects.toMatchObject({
      code: 11000,
      keyPattern: { _id: 1 },
    })
  })

  it('insertIfAbsent도 nameKey를 기록하고 중복 키 오류는 그대로 던진다', async () => {
    await repo.insertIfAbsent(named('Kim'))

    expect(await raw().findOne({ _id: 'c-Kim' })).toMatchObject({ name: 'Kim', nameKey: 'kim' })
    await expect(repo.insertIfAbsent(named('kim'))).rejects.toMatchObject({ code: 11000 })
  })
})
