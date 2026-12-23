import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import { CharacterRepository } from './characterRepository.js'
import { ObjectRepository } from './objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'

describe('CharacterRepository.findActiveRosterEntries (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_roster_test')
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

  /** 저장소의 검증을 거치지 않고 넣는다 — 손상되거나 오래된 문서를 만든다. */
  const insertRaw = (doc: { _id: string; [key: string]: unknown }) =>
    db.collection<{ _id: string; [key: string]: unknown }>('characters').insertOne(doc)

  it('목록에 든 사람만 세 필드로 싣는다', async () => {
    await repo.insert(makeCharacter({ _id: 'c-1', name: '가람', class: 8 }))
    await repo.insert(makeCharacter({ _id: 'c-2', name: '나래', class: 3 }))
    await repo.insert(makeCharacter({ _id: 'c-3', name: '다솜', class: 1 }))

    const found = await repo.findActiveRosterEntries(['c-1', 'c-2'])

    // 순서는 약속하지 않는다.
    expect(found).toHaveLength(2)
    expect(found).toEqual(
      expect.arrayContaining([
        { _id: 'c-1', name: '가람', class: 8 },
        { _id: 'c-2', name: '나래', class: 3 },
      ]),
    )
  })

  it('삭제된 사람과 없는 id는 빠진다', async () => {
    await repo.insert(makeCharacter({ _id: 'c-1', name: '가람', class: 8 }))
    await repo.insert(makeCharacter({ _id: 'c-dead', name: '나래', status: 'deleted' }))

    expect(await repo.findActiveRosterEntries(['c-dead', 'c-gone', 'c-1'])).toStrictEqual([
      { _id: 'c-1', name: '가람', class: 8 },
    ])
  })

  it('빈 목록은 DB를 부르지 않고 빈 배열이다', async () => {
    const collection = vi.spyOn(db, 'collection')
    try {
      expect(await repo.findActiveRosterEntries([])).toStrictEqual([])
      expect(collection).not.toHaveBeenCalled()

      // 감시가 실제로 걸려 있다 — 한 명이라도 있으면 부른다.
      await repo.findActiveRosterEntries(['c-1'])
      expect(collection).toHaveBeenCalled()
    } finally {
      collection.mockRestore()
    }
  })

  it('명부에 필요 없는 필드가 손상된 문서는 읽힌다', async () => {
    await insertRaw({ ...makeCharacter({ _id: 'c-1', name: '가람', class: 8 }), gold: '많음' })

    // 문서 전체 검증은 거부하는 문서다.
    await expect(repo.findById('c-1')).rejects.toThrow()
    expect(await repo.findActiveRosterEntries(['c-1'])).toStrictEqual([
      { _id: 'c-1', name: '가람', class: 8 },
    ])
  })

  it.each([
    ['이름', { name: 7 }],
    ['직업', { class: '검사' }],
  ])('%s이 손상된 문서가 섞이면 reject한다', async (_label, broken) => {
    await repo.insert(makeCharacter({ _id: 'c-1', name: '가람' }))
    await insertRaw({ ...makeCharacter({ _id: 'c-bad', name: '나래' }), ...broken })

    await expect(repo.findActiveRosterEntries(['c-1', 'c-bad'])).rejects.toThrow(
      Object.keys(broken)[0],
    )
  })

  it('status와 schemaVersion이 없는 구버전 문서도 읽힌다', async () => {
    await insertRaw({ _id: 'c-old', name: '영희', class: 1, race: 3 })

    expect(await repo.findActiveRosterEntries(['c-old'])).toStrictEqual([
      { _id: 'c-old', name: '영희', class: 1 },
    ])
  })
})
