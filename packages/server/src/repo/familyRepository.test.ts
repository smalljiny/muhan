import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { Db } from 'mongodb'
import { FamilyRepository, type Family } from './familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const NOW = new Date(Date.UTC(2026, 11, 22, 0, 0, 0))
const at = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000)

type RawFamily = { _id: number } & Record<string, unknown>
type IndexInfo = { key: Record<string, number>; unique?: boolean }
type RawMember = { _id: string } & Record<string, unknown>

const FAMILY: Family = {
  id: 1,
  name: '낭인',
  bossName: '가람',
  subsidyUnits: 10,
  dissolved: false,
  createdAt: NOW,
  updatedAt: NOW,
}

const { id: FAMILY_ID, ...FAMILY_FIELDS } = FAMILY
const FAMILY_DOC: RawFamily = { _id: FAMILY_ID, ...FAMILY_FIELDS }

const MEMBER_DOC: RawMember = { _id: 'char-a', familyId: 1, status: 'member', since: NOW }

describe('FamilyRepository 읽기 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: FamilyRepository

  const families = () => db.collection<RawFamily>('families')
  const members = () => db.collection<RawMember>('familyMembers')

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_family_repo_test')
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

  describe('init', () => {
    it('다시 호출해도 성공하고 두 인덱스가 하나씩 있다', async () => {
      await repo.init()

      const familyIndexes = (await families().listIndexes().toArray()) as IndexInfo[]
      const memberIndexes = (await members().listIndexes().toArray()) as IndexInfo[]
      expect(familyIndexes.map(({ key, unique }) => ({ key, unique }))).toEqual([
        { key: { _id: 1 }, unique: undefined },
        { key: { name: 1 }, unique: true },
      ])
      expect(memberIndexes.map(({ key }) => key)).toEqual([{ _id: 1 }, { familyId: 1, since: 1 }])
    })
  })

  describe('패거리 표', () => {
    it('패거리가 없으면 빈 목록과 null이다', async () => {
      expect(await repo.listFamilies()).toEqual([])
      expect(await repo.getFamily(1)).toBeNull()
      expect(await repo.findFamilyByName('낭인')).toBeNull()
    })

    it('listFamilies는 해체한 패거리도 번호 순서로 싣는다(command11.c:539)', async () => {
      await families().insertMany([
        { ...FAMILY_DOC, _id: 15, name: '회용사' },
        { ...FAMILY_DOC, _id: 2, name: '무영문', dissolved: true },
        FAMILY_DOC,
      ])

      const listed = await repo.listFamilies()
      expect(listed.map(({ id, dissolved }) => ({ id, dissolved }))).toEqual([
        { id: 1, dissolved: false },
        { id: 2, dissolved: true },
        { id: 15, dissolved: false },
      ])
    })

    it('getFamily는 문서의 _id를 id로 바꿔 돌려준다', async () => {
      await families().insertOne(FAMILY_DOC)

      expect(await repo.getFamily(1)).toEqual(FAMILY)
      expect(await repo.getFamily(2)).toBeNull()
    })

    it('findFamilyByName은 완전 일치만 찾는다(strcmp, command11.c:547)', async () => {
      await families().insertOne({ ...FAMILY_DOC, name: 'Ronin' })

      expect((await repo.findFamilyByName('Ronin'))?.id).toBe(1)
      expect(await repo.findFamilyByName('ronin')).toBeNull()
      expect(await repo.findFamilyByName('Ron')).toBeNull()
      // 이름 규칙에 맞지 않는 입력도 던지지 않고 못 찾는다.
      expect(await repo.findFamilyByName('')).toBeNull()
    })

    it('다른 번호가 같은 이름을 쓰면 unique 인덱스가 막는다', async () => {
      await repo.putFamily(FAMILY)

      await expect(repo.putFamily({ ...FAMILY, id: 2 })).rejects.toThrow(/E11000/)
      expect(await families().countDocuments()).toBe(1)
    })

    it.each<{ name: string; patch: Record<string, unknown> }>([
      { name: '여분 키', patch: { news: '공지' } },
      { name: '번호 0', patch: { _id: 0 } },
      { name: '번호 16', patch: { _id: 16 } },
      { name: '15바이트 이름', patch: { name: 'a'.repeat(15) } },
      { name: '빈 두목 이름', patch: { bossName: '' } },
      { name: '보조금 10001', patch: { subsidyUnits: 10_001 } },
      { name: '음수 보조금', patch: { subsidyUnits: -1 } },
      { name: '정수가 아닌 보조금', patch: { subsidyUnits: 1.5 } },
      { name: '불리언이 아닌 dissolved', patch: { dissolved: 'no' } },
      { name: '날짜가 아닌 createdAt', patch: { createdAt: '2026-12-22' } },
    ])('$name인 문서를 읽으면 throw한다', async ({ patch }) => {
      await families().insertOne({ ...FAMILY_DOC, ...patch })

      await expect(repo.listFamilies()).rejects.toThrow()
    })

    it('getFamily·findFamilyByName도 읽은 문서를 검증한다', async () => {
      await families().insertOne({ ...FAMILY_DOC, extra: 1 })

      await expect(repo.getFamily(1)).rejects.toThrow()
      await expect(repo.findFamilyByName('낭인')).rejects.toThrow()
    })

    it('범위 밖 번호나 객체를 필터로 받으면 throw한다(필터 주입 방지)', async () => {
      await expect(repo.getFamily(0)).rejects.toThrow()
      await expect(repo.getFamily(16)).rejects.toThrow()
      await expect(repo.getFamily({ $gt: 0 } as unknown as number)).rejects.toThrow()
      await expect(repo.findFamilyByName({ $ne: '' } as unknown as string)).rejects.toThrow()
    })
  })

  describe('소속 행', () => {
    it('findMembership은 그 캐릭터의 행을 돌려주고 없으면 null이다', async () => {
      await members().insertOne(MEMBER_DOC)

      expect(await repo.findMembership('char-a')).toEqual({
        characterId: 'char-a',
        familyId: 1,
        status: 'member',
        since: NOW,
      })
      expect(await repo.findMembership('char-b')).toBeNull()
    })

    it('listMembershipsOf는 그 패거리의 행만 since 순서로 싣는다(같으면 id 순서)', async () => {
      await members().insertMany([
        { ...MEMBER_DOC, _id: 'char-c', since: at(20) },
        { ...MEMBER_DOC, _id: 'char-d', since: at(10), status: 'applicant' },
        { ...MEMBER_DOC, _id: 'char-b', since: at(10) },
        { ...MEMBER_DOC, _id: 'char-a', since: at(30) },
        { ...MEMBER_DOC, _id: 'char-e', since: at(0), familyId: 2 },
      ])

      const listed = await repo.listMembershipsOf(1)
      expect(listed.map(({ characterId }) => characterId)).toEqual([
        'char-b',
        'char-d',
        'char-c',
        'char-a',
      ])
      expect(await repo.listMembershipsOf(3)).toEqual([])
    })

    it('findMembershipsIn은 준 캐릭터 가운데 그 패거리의 행만 찾는다', async () => {
      await members().insertMany([
        MEMBER_DOC,
        { ...MEMBER_DOC, _id: 'char-b', status: 'applicant' },
        { ...MEMBER_DOC, _id: 'char-c', familyId: 2 },
        { ...MEMBER_DOC, _id: 'char-d' },
      ])

      const found = await repo.findMembershipsIn(1, ['char-a', 'char-b', 'char-c', 'char-x'])
      expect(found.map(({ characterId }) => characterId).sort()).toEqual(['char-a', 'char-b'])
      expect(await repo.findMembershipsIn(1, [])).toEqual([])
    })

    it('countMemberships는 패거리원과 신청자를 따로 센다', async () => {
      await members().insertMany([
        MEMBER_DOC,
        { ...MEMBER_DOC, _id: 'char-b' },
        { ...MEMBER_DOC, _id: 'char-c', status: 'applicant' },
        { ...MEMBER_DOC, _id: 'char-d', familyId: 2 },
      ])

      expect(await repo.countMemberships(1)).toEqual({ members: 2, applicants: 1 })
      expect(await repo.countMemberships(3)).toEqual({ members: 0, applicants: 0 })
    })

    it.each<{ name: string; patch: Record<string, unknown> }>([
      { name: '여분 키', patch: { extra: 1 } },
      { name: '모르는 status', patch: { status: 'boss' } },
      { name: '날짜가 아닌 since', patch: { since: 0 } },
    ])('$name인 행을 읽으면 throw한다', async ({ patch }) => {
      await members().insertOne({ ...MEMBER_DOC, ...patch })

      await expect(repo.findMembership('char-a')).rejects.toThrow()
      await expect(repo.listMembershipsOf(1)).rejects.toThrow()
      await expect(repo.findMembershipsIn(1, ['char-a'])).rejects.toThrow()
    })

    it('범위 밖 번호 행을 읽으면 throw한다', async () => {
      await members().insertOne({ ...MEMBER_DOC, familyId: 16 })

      await expect(repo.findMembership('char-a')).rejects.toThrow()
    })

    it('객체·빈 id를 필터로 받으면 throw한다(필터 주입 방지)', async () => {
      const injected = { $ne: '' } as unknown as string
      await expect(repo.findMembership(injected)).rejects.toThrow()
      await expect(repo.findMembership('')).rejects.toThrow()
      await expect(repo.findMembershipsIn(1, [injected])).rejects.toThrow()
      await expect(repo.listMembershipsOf({ $gt: 0 } as unknown as number)).rejects.toThrow()
      await expect(repo.countMemberships(0)).rejects.toThrow()
    })
  })
})
