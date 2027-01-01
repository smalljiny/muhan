import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import { CharacterRepository } from './characterRepository.js'
import { ObjectRepository } from './objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'

describe('CharacterRepository.findAccountRefByName (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_account_ref_test')
    db = harness.db
    const objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    repo = new CharacterRepository(db, objects)
    await objects.init()
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('characters').deleteMany({})
  })

  it('_id, name, accountId만 돌려준다', async () => {
    await repo.insert(makeCharacter({ name: '철수', accountId: 'acct-7' }))

    expect(await repo.findAccountRefByName('철수')).toStrictEqual({
      _id: 'char-1',
      name: '철수',
      accountId: 'acct-7',
    })
  })

  it('없는 이름은 null이다', async () => {
    expect(await repo.findAccountRefByName('아무도')).toBeNull()
  })

  it('지운 캐릭터의 이름으로도 계정을 찾는다. 다른 이름 조회는 지운 이름을 찾지 못한다', async () => {
    await repo.insert(makeCharacter({ name: '철수', accountId: 'acct-7' }))
    await repo.softDelete('char-1')

    expect(await repo.findAccountRefByName('철수')).toStrictEqual({
      _id: 'char-1',
      name: '철수',
      accountId: 'acct-7',
    })
    expect(await repo.findFingerProfileByName('철수')).toBeNull()
    expect(await repo.findActiveByName('철수')).toBeNull()
  })

  it.each([
    { deleted: 'Kim', living: 'kim', input: 'kim' },
    { deleted: 'kIm', living: 'Kim', input: 'kIm' },
  ])(
    '지운 $deleted이 앞 순위여도 살아 있는 $living을 고른다',
    async ({ deleted, living, input }) => {
      const characters = db.collection<{ _id: string }>('characters')
      await characters.insertOne(
        makeCharacter({ _id: 'c-old', name: deleted, accountId: 'acct-old', status: 'deleted' }),
      )
      await characters.insertOne(
        makeCharacter({ _id: 'c-new', name: living, accountId: 'acct-new' }),
      )

      expect(await repo.findAccountRefByName(input)).toMatchObject({ _id: 'c-new', name: living })
    },
  )

  it('저장값이 스키마를 어기면 reject한다', async () => {
    await db
      .collection<{ _id: string; [key: string]: unknown }>('characters')
      .insertOne({ _id: 'c-bad', name: '영희' })

    await expect(repo.findAccountRefByName('영희')).rejects.toMatchObject({ name: 'ZodError' })
  })

  it.each([
    ['빈 이름', ''],
    ['연산자 객체', { $ne: '' }],
  ])('%s은 reject한다', async (_label, name) => {
    await expect(repo.findAccountRefByName(name as string)).rejects.toMatchObject({
      name: 'ZodError',
    })
  })

  it.each([
    { stored: ['Kim', 'kim'], input: 'kim', expected: 'Kim' },
    { stored: ['kim', 'Kim'], input: 'KIM', expected: 'Kim' },
    { stored: ['kim', 'kIm'], input: 'kIm', expected: 'kIm' },
    { stored: ['kim'], input: 'Kim', expected: 'kim' },
    { stored: ['KIM'], input: 'kim', expected: null },
    { stored: ['철수'], input: '철', expected: null },
  ])('저장 $stored에서 $input 조회 → $expected', async ({ stored, input, expected }) => {
    // 대소문자만 다른 이름은 이제 insert로 함께 만들 수 없어 옛 문서처럼 바로 넣는다.
    for (const name of stored) {
      await db
        .collection<{ _id: string }>('characters')
        .insertOne(makeCharacter({ _id: `c-${name}`, name, accountId: `acct-${name}` }))
    }

    expect(await repo.findAccountRefByName(input)).toStrictEqual(
      expected === null
        ? null
        : { _id: `c-${expected}`, name: expected, accountId: `acct-${expected}` },
    )
  })
})
