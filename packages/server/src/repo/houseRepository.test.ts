import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { Db } from 'mongodb'
import { HouseRepository } from './houseRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const NOW = new Date(Date.UTC(2026, 11, 24, 0, 0, 0))
const LATER = new Date(NOW.getTime() + 1000)

type RawResident = { _id: string } & Record<string, unknown>
type RawInvites = { _id: number } & Record<string, unknown>

const namesOf = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `손님${index}`)

describe('HouseRepository (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: HouseRepository

  const residents = () => db.collection<RawResident>('houseResidents')
  const invites = () => db.collection<RawInvites>('houseInvites')

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_house_repo_test')
    db = harness.db
    repo = new HouseRepository(db)
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all([residents().deleteMany({}), invites().deleteMany({})])
  })

  describe('거주자', () => {
    it('아무도 없으면 빈 목록이다', async () => {
      expect(await repo.listResidents()).toEqual([])
    })

    it('번호를 주면 캐릭터 id를 _id로 하는 문서가 생긴다', async () => {
      await repo.assignResident('char-a', 5, NOW)

      expect(await residents().find().toArray()).toEqual([
        { _id: 'char-a', houseId: 5, since: NOW },
      ])
    })

    it('번호 순서로, 같은 번호는 받은 순서로 읽는다', async () => {
      await repo.assignResident('char-a', 7, NOW)
      await repo.assignResident('char-b', 5, LATER)
      await repo.assignResident('char-c', 5, NOW)

      expect(await repo.listResidents()).toEqual([
        { characterId: 'char-c', houseId: 5, since: NOW },
        { characterId: 'char-b', houseId: 5, since: LATER },
        { characterId: 'char-a', houseId: 7, since: NOW },
      ])
    })

    it('한 번호를 두 캐릭터가 가질 수 있다', async () => {
      await repo.assignResident('char-a', 5, NOW)
      await repo.assignResident('char-b', 5, NOW)

      const listed = await repo.listResidents()
      expect(listed.map(({ characterId, houseId }) => [characterId, houseId])).toEqual([
        ['char-a', 5],
        ['char-b', 5],
      ])
    })

    it('한 캐릭터에 다시 주면 번호와 받은 때가 바뀌고 문서는 하나다', async () => {
      await repo.assignResident('char-a', 5, NOW)
      await repo.assignResident('char-a', 6, LATER)

      expect(await repo.listResidents()).toEqual([
        { characterId: 'char-a', houseId: 6, since: LATER },
      ])
    })

    it('거두면 그 캐릭터의 문서만 없어지고, 없는 캐릭터면 false다', async () => {
      await repo.assignResident('char-a', 5, NOW)
      await repo.assignResident('char-b', 5, NOW)

      expect(await repo.releaseResident('char-a')).toBe(true)
      expect(await repo.releaseResident('char-a')).toBe(false)
      expect((await repo.listResidents()).map(({ characterId }) => characterId)).toEqual(['char-b'])
    })

    it('번호는 1과 127을 받고 0, 128, 정수가 아닌 값을 거부한다', async () => {
      await repo.assignResident('char-a', 1, NOW)
      await repo.assignResident('char-b', 127, NOW)

      for (const houseId of [0, 128, -1, 1.5, Number.NaN]) {
        await expect(repo.assignResident('char-c', houseId, NOW)).rejects.toThrow()
      }
      expect(await residents().countDocuments()).toBe(2)
    })

    it('캐릭터 id가 비었거나 문자열이 아니면 거부한다', async () => {
      await repo.assignResident('char-a', 5, NOW)
      const operator = { $ne: '' } as unknown as string

      await expect(repo.assignResident('', 5, NOW)).rejects.toThrow()
      await expect(repo.releaseResident('')).rejects.toThrow()
      await expect(repo.releaseResident(operator)).rejects.toThrow()
      expect(await residents().countDocuments()).toBe(1)
    })

    it('저장된 번호가 범위 밖이면 읽기가 실패한다', async () => {
      await residents().insertOne({ _id: 'char-a', houseId: 0, since: NOW })

      await expect(repo.listResidents()).rejects.toThrow()
    })
  })

  describe('초대 명단', () => {
    it('명단이 없으면 빈 목록이다', async () => {
      expect(await repo.listInvites()).toEqual([])
    })

    it('저장하면 번호를 _id로 하는 문서가 되고, 넣은 순서와 글자를 지킨다', async () => {
      await repo.saveInvites(5, ['나그네', 'Alice'], NOW)

      expect(await invites().find().toArray()).toEqual([
        { _id: 5, names: ['나그네', 'Alice'], updatedAt: NOW },
      ])
    })

    it('다시 저장하면 그 번호의 명단만 통째로 바뀐다', async () => {
      await repo.saveInvites(6, ['가람'], NOW)
      await repo.saveInvites(5, ['나그네', '가람'], NOW)
      await repo.saveInvites(5, ['가람'], LATER)

      expect(await repo.listInvites()).toEqual([
        { houseId: 5, names: ['가람'], updatedAt: LATER },
        { houseId: 6, names: ['가람'], updatedAt: NOW },
      ])
    })

    it('빈 명단을 저장하면 그 번호의 문서가 없어지고, 문서가 없어도 성공한다', async () => {
      await repo.saveInvites(5, ['나그네'], NOW)
      await repo.saveInvites(6, ['나그네'], NOW)
      await repo.saveInvites(5, [], LATER)
      await repo.saveInvites(5, [], LATER)

      expect((await invites().find().toArray()).map(({ _id }) => _id)).toEqual([6])
    })

    it('열 명은 받고 열한 명은 거부하며 앞의 명단을 둔다', async () => {
      await repo.saveInvites(5, namesOf(10), NOW)

      await expect(repo.saveInvites(5, namesOf(11), LATER)).rejects.toThrow()
      expect(await repo.listInvites()).toEqual([{ houseId: 5, names: namesOf(10), updatedAt: NOW }])
    })

    it('번호 0과 128은 빈 명단이어도 거부한다', async () => {
      for (const houseId of [0, 128]) {
        await expect(repo.saveInvites(houseId, ['나그네'], NOW)).rejects.toThrow()
        await expect(repo.saveInvites(houseId, [], NOW)).rejects.toThrow()
      }
      expect(await invites().countDocuments()).toBe(0)
    })

    it('이름은 40자까지 받고 빈 이름과 41자는 거부한다', async () => {
      await repo.saveInvites(5, ['가'.repeat(40)], NOW)

      await expect(repo.saveInvites(6, [''], NOW)).rejects.toThrow()
      await expect(repo.saveInvites(6, ['가'.repeat(41)], NOW)).rejects.toThrow()
      expect(await invites().countDocuments()).toBe(1)
    })

    it('저장된 명단이 비었거나 열 명을 넘으면 읽기가 실패한다', async () => {
      for (const names of [[], namesOf(11)]) {
        await invites().deleteMany({})
        await invites().insertOne({ _id: 5, names, updatedAt: NOW })
        await expect(repo.listInvites()).rejects.toThrow()
      }
    })
  })
})
