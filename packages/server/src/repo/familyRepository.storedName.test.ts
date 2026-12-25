import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from 'mongodb'
import { FamilyRepository, type Family } from './familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

/**
 * 이름 금지 문자가 넓어지기 전에 저장된 패거리 이름(stored-family-names 스펙 §3.1) — 읽을 때는 금지 문자를
 * 보지 않고 저장된 값을 그대로 돌려주며, 새로 쓸 때만 거부한다.
 */

const NOW = new Date(Date.UTC(2026, 11, 23))
const LATER = new Date(NOW.getTime() + 60_000)
const STORED_NAME = '낭\u200B인'

const FIELDS = {
  name: '낭인',
  bossName: '가람',
  subsidyUnits: 10,
  dissolved: false,
  createdAt: NOW,
  updatedAt: NOW,
}
const FAMILY: Family = { id: 1, ...FIELDS }

describe('FamilyRepository 저장된 이름 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: FamilyRepository

  const families = () => db.collection<{ _id: number } & Record<string, unknown>>('families')
  const members = () => db.collection<{ _id: string } & Record<string, unknown>>('familyMembers')
  /** 쓰기 규칙을 거치지 않고 문서를 직접 넣는다. */
  const seed = async (name: string, id = 1): Promise<void> => {
    await families().insertOne({ ...FIELDS, _id: id, name })
  }
  const rawFamilies = () => families().find().sort({ _id: 1 }).toArray()

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_family_repo_stored_name_test')
    db = harness.db
    repo = new FamilyRepository(db)
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all([families().deleteMany({}), members().deleteMany({})])
  })

  describe.each([
    ['금지 문자가 섞인 이름', STORED_NAME],
    ['금지 문자뿐인 이름', '\u200B\u3164'],
    ['지우면 해체 표시가 되는 이름', '*해\u200B체*'],
  ])('%s', (_label, name) => {
    beforeEach(async () => {
      await seed(name)
      await seed('사악', 2)
    })

    it('listFamilies는 다른 패거리와 함께 저장된 값 그대로 싣는다', async () => {
      expect(await repo.listFamilies()).toEqual([
        { ...FAMILY, name },
        { ...FAMILY, id: 2, name: '사악' },
      ])
    })

    it('getFamily는 저장된 값 그대로 돌려준다', async () => {
      expect(await repo.getFamily(1)).toEqual({ ...FAMILY, name })
    })

    it('findFamilyByName은 저장된 값과 정확히 같은 이름으로 찾는다', async () => {
      expect(await repo.findFamilyByName(name)).toEqual({ ...FAMILY, name })
    })
  })

  it('findFamilyByName은 금지 문자를 지운 이름으로는 찾지 않는다', async () => {
    await seed(STORED_NAME)

    expect(await repo.findFamilyByName('낭인')).toBeNull()
  })

  it.each([
    ['빈 이름', ''],
    ['공백이 든 이름', '사악 파'],
    ['15바이트 이름', '가나다라마바사a'],
    ['해체 표시', '*해체*'],
  ])('%s인 문서는 세 읽기가 모두 던진다', async (_label, name) => {
    await seed(name)

    await expect(repo.listFamilies()).rejects.toThrow()
    await expect(repo.getFamily(1)).rejects.toThrow()
    await expect(repo.findFamilyByName(name)).rejects.toThrow()
  })

  describe('putFamily', () => {
    it('금지 문자가 든 이름은 거부하고 쓰지 않는다', async () => {
      await expect(repo.putFamily({ ...FAMILY, name: STORED_NAME })).rejects.toThrow(/금지 문자/)

      expect(await rawFamilies()).toEqual([])
    })

    it('읽은 문서를 그대로 다시 써도 거부하고 문서를 바꾸지 않는다', async () => {
      await seed(STORED_NAME)
      const family = { ...FAMILY, name: STORED_NAME, subsidyUnits: 20 }

      await expect(repo.putFamily(family)).rejects.toThrow(/금지 문자/)

      expect(await rawFamilies()).toEqual([{ ...FIELDS, _id: 1, name: STORED_NAME }])
    })
  })

  describe('이름을 보지 않는 운영 쓰기', () => {
    const stored = { ...FIELDS, _id: 1, name: STORED_NAME, updatedAt: LATER }

    beforeEach(() => seed(STORED_NAME))

    it('setBoss는 두목만 바꾼다', async () => {
      expect(await repo.setBoss(1, '나래', LATER)).toBe(true)
      expect(await rawFamilies()).toEqual([{ ...stored, bossName: '나래' }])
    })

    it('setSubsidy는 보조금만 바꾼다', async () => {
      expect(await repo.setSubsidy(1, 20, LATER)).toBe(true)
      expect(await rawFamilies()).toEqual([{ ...stored, subsidyUnits: 20 }])
    })

    it('dissolveFamily는 해체 표시를 남기고 소속 행을 지운다', async () => {
      await members().insertOne({ _id: 'char-a', familyId: 1, status: 'member', since: NOW })

      expect(await repo.dissolveFamily(1, LATER)).toBe(1)
      expect(await rawFamilies()).toEqual([{ ...stored, dissolved: true }])
      expect(await members().countDocuments()).toBe(0)
    })
  })
})
