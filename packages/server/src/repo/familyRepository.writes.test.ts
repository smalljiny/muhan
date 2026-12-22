import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { Db } from 'mongodb'
import { FamilyRepository, type Family, type FamilyMembershipStatus } from './familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const NOW = new Date(Date.UTC(2026, 11, 22, 0, 0, 0))
const LATER = new Date(NOW.getTime() + 60_000)

const FAMILY: Family = {
  id: 1,
  name: '낭인',
  bossName: '가람',
  subsidyUnits: 10,
  dissolved: false,
  createdAt: NOW,
  updatedAt: NOW,
}

describe('FamilyRepository 쓰기 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: FamilyRepository

  const families = () => db.collection<{ _id: number }>('families')
  const members = () => db.collection<{ _id: string } & Record<string, unknown>>('familyMembers')

  const seed = async (
    characterId: string,
    familyId: number,
    status: FamilyMembershipStatus,
    since = NOW,
  ): Promise<void> => {
    await members().insertOne({ _id: characterId, familyId, status, since })
  }
  const row = (characterId = 'char-a') => repo.findMembership(characterId)

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_family_repo_writes_test')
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

  describe('insertApplicant', () => {
    it('행이 없으면 신청 행을 넣는다', async () => {
      expect(await repo.insertApplicant('char-a', 1, NOW)).toBe(true)
      expect(await members().find().toArray()).toEqual([
        { _id: 'char-a', familyId: 1, status: 'applicant', since: NOW },
      ])
    })

    it.each<{ status: FamilyMembershipStatus; familyId: number }>([
      { status: 'member', familyId: 1 },
      { status: 'applicant', familyId: 1 },
      { status: 'member', familyId: 2 },
      { status: 'applicant', familyId: 2 },
    ])('패거리 $familyId의 $status 행이 이미 있으면 false이고 그대로 둔다', async (existing) => {
      await seed('char-a', existing.familyId, existing.status)

      expect(await repo.insertApplicant('char-a', 1, LATER)).toBe(false)
      expect(await row()).toEqual({ characterId: 'char-a', ...existing, since: NOW })
    })

    it('같은 캐릭터가 두 패거리에 동시에 신청하면 정확히 하나만 성공한다', async () => {
      const results = await Promise.all([
        repo.insertApplicant('char-a', 1, NOW),
        repo.insertApplicant('char-a', 2, NOW),
      ])

      expect(results.filter(Boolean)).toHaveLength(1)
      expect((await row())?.familyId).toBe(results[0] ? 1 : 2)
    })

    it('중복 키가 아닌 오류는 삼키지 않는다', async () => {
      await expect(repo.insertApplicant('', 1, NOW)).rejects.toThrow()
      await expect(repo.insertApplicant('char-a', 16, NOW)).rejects.toThrow()

      const failure = new Error('연결 끊김')
      const failingDb = {
        collection: () => ({ insertOne: () => Promise.reject(failure) }),
      } as unknown as Db
      await expect(new FamilyRepository(failingDb).insertApplicant('char-a', 1, NOW)).rejects.toBe(
        failure,
      )
    })
  })

  describe('cancelApplication', () => {
    it('그 패거리의 신청 행만 지운다', async () => {
      await seed('char-a', 1, 'applicant')

      expect(await repo.cancelApplication('char-a', 2)).toBe(false)
      expect(await repo.cancelApplication('char-b', 1)).toBe(false)
      expect(await repo.cancelApplication('char-a', 1)).toBe(true)
      expect(await repo.cancelApplication('char-a', 1)).toBe(false)
      expect(await row()).toBeNull()
    })

    it('패거리원 행은 지우지 않는다', async () => {
      await seed('char-a', 1, 'member')

      expect(await repo.cancelApplication('char-a', 1)).toBe(false)
      expect(await row()).not.toBeNull()
    })
  })

  describe('promoteApplicant · demoteMember', () => {
    it('신청자를 패거리원으로 올리고 허가 시각을 since에 싣는다(명부 끝에 붙임, command11.c:636)', async () => {
      await seed('char-a', 1, 'applicant')

      expect(await repo.promoteApplicant('char-a', 1, LATER)).toBe(true)
      expect(await row()).toEqual({
        characterId: 'char-a',
        familyId: 1,
        status: 'member',
        since: LATER,
      })
    })

    it('먼저 신청했어도 나중에 허가받으면 명부에서 뒤에 온다', async () => {
      await seed('char-a', 1, 'applicant', NOW)
      await seed('char-b', 1, 'applicant', new Date(NOW.getTime() + 1000))
      await repo.promoteApplicant('char-b', 1, LATER)
      await repo.promoteApplicant('char-a', 1, new Date(LATER.getTime() + 1000))

      const listed = await repo.listMembershipsOf(1)
      expect(listed.map(({ characterId }) => characterId)).toEqual(['char-b', 'char-a'])
    })

    it('다른 패거리의 신청자·이미 패거리원·행 없음은 false다', async () => {
      await seed('char-a', 2, 'applicant')
      await seed('char-b', 1, 'member')

      expect(await repo.promoteApplicant('char-a', 1, LATER)).toBe(false)
      expect(await repo.promoteApplicant('char-b', 1, LATER)).toBe(false)
      expect(await repo.promoteApplicant('char-c', 1, LATER)).toBe(false)
      expect((await row('char-b'))?.since).toEqual(NOW)
    })

    it('같은 신청자를 동시에 두 번 허가하면 정확히 하나만 성공한다', async () => {
      await seed('char-a', 1, 'applicant')

      const results = await Promise.all([
        repo.promoteApplicant('char-a', 1, LATER),
        repo.promoteApplicant('char-a', 1, LATER),
      ])

      expect([...results].sort()).toEqual([false, true])
    })

    it('demoteMember는 허가를 되돌려 원래 신청 행으로 만든다', async () => {
      await seed('char-a', 1, 'applicant')
      const before = await row()
      await repo.promoteApplicant('char-a', 1, LATER)

      expect(await repo.demoteMember('char-a', 1, NOW)).toBe(true)
      expect(await row()).toEqual(before)
    })

    it('demoteMember는 다른 패거리원·신청자·행 없음에 false다', async () => {
      await seed('char-a', 2, 'member')
      await seed('char-b', 1, 'applicant')

      expect(await repo.demoteMember('char-a', 1, NOW)).toBe(false)
      expect(await repo.demoteMember('char-b', 1, NOW)).toBe(false)
      expect(await repo.demoteMember('char-c', 1, NOW)).toBe(false)
    })
  })

  describe('removeMember · restoreMember', () => {
    it('그 패거리의 패거리원 행만 지운다', async () => {
      await seed('char-a', 1, 'member')
      await seed('char-b', 1, 'applicant')

      expect(await repo.removeMember('char-a', 2)).toBe(false)
      expect(await repo.removeMember('char-b', 1)).toBe(false)
      expect(await repo.removeMember('char-a', 1)).toBe(true)
      expect(await row()).toBeNull()
      expect(await row('char-b')).not.toBeNull()
    })

    it('같은 패거리원을 동시에 두 번 지우면 정확히 하나만 성공한다', async () => {
      await seed('char-a', 1, 'member')

      const results = await Promise.all([
        repo.removeMember('char-a', 1),
        repo.removeMember('char-a', 1),
      ])

      expect([...results].sort()).toEqual([false, true])
    })

    it('restoreMember는 지운 행을 원래 since로 되살린다', async () => {
      await seed('char-a', 1, 'member')
      const before = await row()
      await repo.removeMember('char-a', 1)

      expect(await repo.restoreMember('char-a', 1, NOW)).toBe(true)
      expect(await row()).toEqual(before)
    })

    it('그 사이 다른 행이 생겼으면 restoreMember는 false이고 덮어쓰지 않는다', async () => {
      await seed('char-a', 2, 'applicant')

      expect(await repo.restoreMember('char-a', 1, NOW)).toBe(false)
      expect((await row())?.familyId).toBe(2)
    })
  })

  describe('운영 쓰기', () => {
    it('putFamily는 새 번호에 넣고, 있던 번호는 통째로 바꾼다', async () => {
      await repo.putFamily({ ...FAMILY, dissolved: true })
      const next: Family = { ...FAMILY, name: '무영문', bossName: '나래', subsidyUnits: 0 }
      await repo.putFamily(next)

      expect(await repo.listFamilies()).toEqual([next])
    })

    it.each<{ name: string; patch: Partial<Family> }>([
      { name: '번호 0', patch: { id: 0 } },
      { name: '번호 16', patch: { id: 16 } },
      { name: '해체 표시 이름', patch: { name: '*해체*' } },
      { name: '빈 두목', patch: { bossName: '' } },
      { name: '보조금 10001', patch: { subsidyUnits: 10_001 } },
    ])('$name인 패거리는 throw하고 쓰지 않는다', async ({ patch }) => {
      await expect(repo.putFamily({ ...FAMILY, ...patch })).rejects.toThrow()
      expect(await families().countDocuments()).toBe(0)
    })

    it('setBoss·setSubsidy는 그 값과 updatedAt만 바꾼다', async () => {
      await repo.putFamily(FAMILY)

      expect(await repo.setBoss(1, '나래', LATER)).toBe(true)
      expect(await repo.getFamily(1)).toEqual({ ...FAMILY, bossName: '나래', updatedAt: LATER })
      expect(await repo.setSubsidy(1, 0, LATER)).toBe(true)
      expect(await repo.getFamily(1)).toEqual({
        ...FAMILY,
        bossName: '나래',
        subsidyUnits: 0,
        updatedAt: LATER,
      })
    })

    it('없는 번호는 false이고 문서를 만들지 않는다', async () => {
      expect(await repo.setBoss(2, '나래', NOW)).toBe(false)
      expect(await repo.setSubsidy(2, 1, NOW)).toBe(false)
      expect(await families().countDocuments()).toBe(0)
    })

    it('범위 밖 값은 throw하고 그대로 둔다', async () => {
      await repo.putFamily(FAMILY)

      await expect(repo.setBoss(1, '', LATER)).rejects.toThrow()
      await expect(repo.setSubsidy(1, 10_001, LATER)).rejects.toThrow()
      await expect(repo.setSubsidy(1, -1, LATER)).rejects.toThrow()
      expect(await repo.getFamily(1)).toEqual(FAMILY)
    })

    it('dissolveFamily는 문서를 해체로 남기고 그 번호의 행만 지운 수를 돌려준다(D7)', async () => {
      await repo.putFamily(FAMILY)
      await seed('char-a', 1, 'member')
      await seed('char-b', 1, 'applicant')
      await seed('char-c', 2, 'member')

      expect(await repo.dissolveFamily(1, LATER)).toBe(2)

      expect(await repo.getFamily(1)).toEqual({ ...FAMILY, dissolved: true, updatedAt: LATER })
      expect(await repo.listMembershipsOf(1)).toEqual([])
      expect(await row('char-c')).not.toBeNull()
    })
  })

  describe('upsertBossMembership', () => {
    it('행이 없으면 패거리원 행을 넣는다', async () => {
      expect(await repo.upsertBossMembership('char-a', 1, NOW)).toBe(true)
      expect(await members().find().toArray()).toEqual([
        { _id: 'char-a', familyId: 1, status: 'member', since: NOW },
      ])
    })

    it.each<{ status: FamilyMembershipStatus }>([{ status: 'applicant' }, { status: 'member' }])(
      '같은 패거리의 $status 행은 패거리원으로 두고 since를 유지한다',
      async ({ status }) => {
        await seed('char-a', 1, status)

        expect(await repo.upsertBossMembership('char-a', 1, LATER)).toBe(true)
        expect(await row()).toEqual({
          characterId: 'char-a',
          familyId: 1,
          status: 'member',
          since: NOW,
        })
      },
    )

    it('같은 패거리 신청과 겹쳐도 언제나 패거리원 행으로 끝난다', async () => {
      const ids = Array.from({ length: 50 }, (_, index) => `char-${index}`)
      const results = await Promise.all(
        ids.flatMap((id) => [
          repo.insertApplicant(id, 1, NOW).then(() => true),
          repo.upsertBossMembership(id, 1, NOW),
        ]),
      )

      expect(results).not.toContain(false)
      expect(await repo.countMemberships(1)).toEqual({ members: 50, applicants: 0 })
    })

    it('다른 패거리의 행이 있으면 false이고 그대로 둔다', async () => {
      await seed('char-a', 2, 'applicant')

      expect(await repo.upsertBossMembership('char-a', 1, LATER)).toBe(false)
      expect(await row()).toEqual({
        characterId: 'char-a',
        familyId: 2,
        status: 'applicant',
        since: NOW,
      })
    })
  })
})
