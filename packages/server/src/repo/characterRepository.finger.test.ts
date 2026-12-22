import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import { CharacterRepository } from './characterRepository.js'
import { ObjectRepository } from './objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'

describe('CharacterRepository.findFingerProfileByName (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_finger_test')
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

  it('프로필 여섯 키만 돌려준다', async () => {
    await repo.insert(
      makeCharacter({
        name: '철수',
        class: 4,
        race: 2,
        lastSeenAtMs: 1_797_811_200_123,
        lastSeenTick: 42,
      }),
    )

    expect(await repo.findFingerProfileByName('철수')).toStrictEqual({
      _id: 'char-1',
      name: '철수',
      class: 4,
      race: 2,
      lastSeenAtMs: 1_797_811_200_123,
      lastSeenTick: 42,
    })
  })

  it('lastSeenAtMs가 없는 구버전 문서는 그 키 없이 돌려준다', async () => {
    await db
      .collection<{ _id: string; [key: string]: unknown }>('characters')
      .insertOne({ _id: 'c-old', name: '영희', class: 1, race: 3, lastSeenTick: 9 })

    expect(await repo.findFingerProfileByName('영희')).toStrictEqual({
      _id: 'c-old',
      name: '영희',
      class: 1,
      race: 3,
      lastSeenTick: 9,
    })
  })

  it('두 시각이 모두 없으면 네 키만 돌려준다', async () => {
    await repo.insert(makeCharacter({ name: '철수' }))

    const found = await repo.findFingerProfileByName('철수')

    expect(Object.keys(found ?? {}).sort()).toEqual(['_id', 'class', 'name', 'race'])
  })

  it('저장값이 스키마를 어기면 reject한다', async () => {
    await db
      .collection<{ _id: string; [key: string]: unknown }>('characters')
      .insertOne({ _id: 'c-bad', name: '영희', class: 1, race: 3, lastSeenAtMs: -1 })

    await expect(repo.findFingerProfileByName('영희')).rejects.toThrow()
  })

  it('삭제된 캐릭터와 없는 이름은 null이다', async () => {
    await repo.insert(makeCharacter({ name: '철수', status: 'deleted' }))

    expect(await repo.findFingerProfileByName('철수')).toBeNull()
    expect(await repo.findFingerProfileByName('아무도')).toBeNull()
  })

  it.each([
    ['빈 이름', ''],
    ['연산자 객체', { $ne: '' }],
  ])('%s은 reject한다', async (_label, name) => {
    await expect(repo.findFingerProfileByName(name as string)).rejects.toThrow()
  })

  // 두 조회가 같은 후보 규칙을 쓴다 — findActiveByName의 리팩터 전 결과 표이기도 하다.
  it.each([
    { stored: ['Kim', 'kim'], input: 'kim', expected: 'Kim' },
    { stored: ['kim', 'Kim'], input: 'KIM', expected: 'Kim' },
    { stored: ['kim', 'kIm'], input: 'kIm', expected: 'kIm' },
    { stored: ['kim'], input: 'Kim', expected: 'kim' },
    { stored: ['KIM'], input: 'kim', expected: null },
    { stored: ['철수'], input: '철', expected: null },
  ])('저장 $stored에서 $input 조회 → $expected', async ({ stored, input, expected }) => {
    // 이 변경 전에 만든 캐릭터 — 대소문자만 다른 이름은 이제 insert로 함께 만들 수 없다.
    for (const name of stored) {
      await db
        .collection<{ _id: string }>('characters')
        .insertOne(makeCharacter({ _id: `c-${name}`, name }))
    }

    const active = await repo.findActiveByName(input)
    expect(active).toStrictEqual(
      expected === null ? null : { _id: `c-${expected}`, name: expected },
    )
    const profile = await repo.findFingerProfileByName(input)
    expect(profile?._id ?? null).toBe(active?._id ?? null)
  })
})
