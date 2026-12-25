import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import type { Character } from 'shared'
import { CharacterRepository } from './characterRepository.js'
import { CURRENT_CHARACTER_SCHEMA_VERSION, seedDailyUses } from './characterBackfill.js'
import { ObjectRepository } from './objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'

/** 테스트용 유효 Character 팩토리 — 스키마 shape를 정확히 만족한다. */
function makeCharacter(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '철수',
    class: 1,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 100,
    currentRoom: 1,
    level: 1,
    hpCurrent: 55,
    mpCurrent: 40,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: CURRENT_CHARACTER_SCHEMA_VERSION,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    dailyUses: seedDailyUses(1),
    ...overrides,
  }
}

describe('CharacterRepository.findActiveByName (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_find_name_test')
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

  it('한글 이름 정확 일치는 { _id, name }만 돌려준다', async () => {
    await repo.insert(makeCharacter({ _id: 'c-cs', name: '철수' }))

    const found = await repo.findActiveByName('철수')

    expect(found).toEqual({ _id: 'c-cs', name: '철수' })
    expect(Object.keys(found ?? {}).sort()).toEqual(['_id', 'name'])
  })

  it('접두(철)는 찾지 않는다', async () => {
    await repo.insert(makeCharacter({ _id: 'c-cs', name: '철수' }))
    expect(await repo.findActiveByName('철')).toBeNull()
  })

  it('저장 Kim을 kim으로 찾는다(첫 ASCII 대문자화, 원본 up)', async () => {
    await repo.insert(makeCharacter({ _id: 'c-Kim', name: 'Kim' }))
    expect(await repo.findActiveByName('kim')).toEqual({ _id: 'c-Kim', name: 'Kim' })
  })

  it('저장 kim을 kim으로 찾는다(OQ1 — 생성이 대소문자를 고치지 않는 포트)', async () => {
    await repo.insert(makeCharacter({ _id: 'c-kim', name: 'kim' }))
    expect(await repo.findActiveByName('kim')).toEqual({ _id: 'c-kim', name: 'kim' })
  })

  it('Kim·kim 둘 다 있으면 kim 입력은 Kim을 고른다(원본 규칙 우선)', async () => {
    // 이 변경 전에 만든 캐릭터 — 대소문자만 다른 이름은 이제 insert로 함께 만들 수 없다.
    const raw = db.collection<{ _id: string }>('characters')
    await raw.insertOne(makeCharacter({ _id: 'c-kim', name: 'kim', accountId: 'acc-2' }))
    await raw.insertOne(makeCharacter({ _id: 'c-Kim', name: 'Kim' }))
    expect(await repo.findActiveByName('kim')).toEqual({ _id: 'c-Kim', name: 'Kim' })
  })

  it('저장 KIM은 kim으로 찾지 못한다(알려진 차이)', async () => {
    await repo.insert(makeCharacter({ _id: 'c-KIM', name: 'KIM' }))
    expect(await repo.findActiveByName('kim')).toBeNull()
  })

  it('입력 원문과 정확히 같은 이름도 찾는다(kIm → kIm)', async () => {
    await repo.insert(makeCharacter({ _id: 'c-kIm', name: 'kIm' }))
    expect(await repo.findActiveByName('kIm')).toEqual({ _id: 'c-kIm', name: 'kIm' })
  })

  it("status: 'deleted'면 null이다", async () => {
    await repo.insert(makeCharacter({ _id: 'c-dead', name: '철수', status: 'deleted' }))
    expect(await repo.findActiveByName('철수')).toBeNull()
  })

  it('status 필드 없는 구버전 문서는 찾는다', async () => {
    await db
      .collection<{ _id: string; name: string }>('characters')
      .insertOne({ _id: 'c-old', name: '영희' })
    expect(await repo.findActiveByName('영희')).toEqual({ _id: 'c-old', name: '영희' })
  })

  it('없는 이름은 null이다', async () => {
    expect(await repo.findActiveByName('아무도')).toBeNull()
  })

  it("주입 입력 { $ne: '' }는 reject된다", async () => {
    await repo.insert(makeCharacter({ _id: 'c-cs', name: '철수' }))
    await expect(repo.findActiveByName({ $ne: '' } as unknown as string)).rejects.toThrow()
  })

  it("빈 이름('')은 reject된다", async () => {
    await expect(repo.findActiveByName('')).rejects.toThrow()
  })
})
