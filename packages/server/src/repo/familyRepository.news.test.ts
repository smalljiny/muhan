import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import {
  FAMILY_NEWS_LINE_MAX_BYTES,
  FAMILY_NEWS_MAX_LINES,
  FAMILY_NEWS_WRITE_MAX_LINES,
} from 'shared'
import { FamilyRepository } from './familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const NOW = new Date(Date.UTC(2026, 11, 23, 0, 0, 0))
const LATER = new Date(NOW.getTime() + 60_000)

const numbered = (count: number, prefix = '줄'): string[] =>
  Array.from({ length: count }, (_, index) => `${prefix} ${index}`)

describe('FamilyRepository 공지 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: FamilyRepository

  const news = () => db.collection<{ _id: number } & Record<string, unknown>>('familyNews')
  const members = () => db.collection<{ _id: string } & Record<string, unknown>>('familyMembers')
  const seed = async (lines: string[], familyId = 1): Promise<void> => {
    await news().insertOne({ _id: familyId, lines, updatedAt: NOW })
  }

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_family_repo_news_test')
    db = harness.db
    repo = new FamilyRepository(db)
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(
      ['families', 'familyMembers', 'familyNews'].map((name) => db.collection(name).deleteMany({})),
    )
  })

  describe('readNews', () => {
    it('문서가 없으면 빈 배열이고 문서를 만들지 않는다', async () => {
      expect(await repo.readNews(1)).toEqual([])
      expect(await news().countDocuments()).toBe(0)
    })

    it('금지 문자가 든 저장 줄도 읽는다 — 송출 단계가 지운다', async () => {
      await seed(['가\u202E나', ''])

      expect(await repo.readNews(1)).toEqual(['가\u202E나', ''])
    })

    it('저장된 문서가 구조에 어긋나면 throw한다', async () => {
      await seed(numbered(FAMILY_NEWS_MAX_LINES + 1))

      await expect(repo.readNews(1)).rejects.toThrow()
    })
  })

  describe('appendNews', () => {
    it('덧붙인 순서와 빈 줄을 지키고 쓴 시각을 남긴다 // post.c:368-392', async () => {
      expect(await repo.appendNews(1, ['첫 줄', '', '셋째 줄'], NOW)).toBe(true)
      expect(await repo.appendNews(1, ['', '다섯째 줄'], LATER)).toBe(true)

      expect(await repo.readNews(1)).toEqual(['첫 줄', '', '셋째 줄', '', '다섯째 줄'])
      expect(await news().find().toArray()).toEqual([
        { _id: 1, lines: ['첫 줄', '', '셋째 줄', '', '다섯째 줄'], updatedAt: LATER },
      ])
    })

    it.each([
      { before: 99, added: 1 },
      { before: 60, added: 40 },
    ])('$before줄에 $added줄을 붙여 꼭 100줄을 채운다', async ({ before, added }) => {
      const old = numbered(before)
      const lines = numbered(added, '새 줄')
      await seed(old)

      expect(await repo.appendNews(1, lines, LATER)).toBe(true)
      expect(await repo.readNews(1)).toEqual([...old, ...lines])
    })

    it.each([
      { before: 99, added: 2 },
      { before: 61, added: 40 },
      { before: 100, added: 1 },
    ])(
      '$before줄에 $added줄은 넘치므로 false이고 일부도 붙이지 않는다',
      async ({ before, added }) => {
        const old = numbered(before)
        await seed(old)

        expect(await repo.appendNews(1, numbered(added, '새 줄'), LATER)).toBe(false)
        expect(await news().find().toArray()).toEqual([{ _id: 1, lines: old, updatedAt: NOW }])
      },
    )

    it('없는 문서에 동시에 덧붙인 둘이 모두 남는다', async () => {
      // 한 번으로는 둘이 겹치지 않을 수 있어 번호마다 되풀이한다.
      for (let familyId = 1; familyId <= 15; familyId += 1) {
        const results = await Promise.all([
          repo.appendNews(familyId, ['가 1', '가 2'], NOW),
          repo.appendNews(familyId, ['나 1', '나 2'], NOW),
        ])

        expect(results).toEqual([true, true])
        expect([
          ['가 1', '가 2', '나 1', '나 2'],
          ['나 1', '나 2', '가 1', '가 2'],
        ]).toContainEqual(await repo.readNews(familyId))
      }
    })

    it('동시에 여러 번 써도 100줄을 넘지 않고 성공한 쓰기의 줄만 통째로 있다', async () => {
      const writes = Array.from({ length: 20 }, (_, index) => numbered(7, `쓰기 ${index}`))

      const results = await Promise.all(writes.map((lines) => repo.appendNews(1, lines, NOW)))

      const stored = await repo.readNews(1)
      const blocks = Array.from({ length: stored.length / 7 }, (_, index) =>
        stored.slice(index * 7, index * 7 + 7),
      )
      const succeeded = writes.filter((_, index) => results[index])
      // 7줄씩 14번이면 98줄이고 15번째는 넘친다.
      expect(succeeded).toHaveLength(14)
      expect(stored).toHaveLength(98)
      expect(blocks).toEqual(expect.arrayContaining(succeeded))
    })

    it('다른 번호의 공지는 그대로 둔다', async () => {
      await seed(['남의 공지'], 2)

      await repo.appendNews(1, ['우리 공지'], LATER)

      expect(await repo.readNews(2)).toEqual(['남의 공지'])
    })

    it.each<{ name: string; familyId?: number; lines: string[] }>([
      { name: '0줄', lines: [] },
      { name: '41줄', lines: numbered(FAMILY_NEWS_WRITE_MAX_LINES + 1) },
      { name: 'ASCII 80바이트 줄', lines: ['a'.repeat(FAMILY_NEWS_LINE_MAX_BYTES + 1)] },
      { name: '한글 80바이트 줄', lines: ['가'.repeat(40)] },
      { name: '패거리 번호 0', familyId: 0, lines: ['줄'] },
      { name: '패거리 번호 16', familyId: 16, lines: ['줄'] },
    ])('$name은 throw하고 쓰지 않는다', async ({ familyId = 1, lines }) => {
      await expect(repo.appendNews(familyId, lines, NOW)).rejects.toThrow()
      expect(await news().countDocuments()).toBe(0)
    })

    it('79바이트 줄은 받는다', async () => {
      const line = `${'가'.repeat(39)}a`

      expect(await repo.appendNews(1, [line], NOW)).toBe(true)
      expect(await repo.readNews(1)).toEqual([line])
    })

    describe('빈 문서 만들기의 오류', () => {
      const repoWith = (updateOne: () => Promise<unknown>) =>
        new FamilyRepository({ collection: () => ({ updateOne }) } as unknown as Db)

      it('중복 키는 상대가 먼저 만든 것이라 덧붙이기로 넘어간다', async () => {
        const updateOne = vi
          .fn<() => Promise<unknown>>()
          .mockRejectedValueOnce(Object.assign(new Error('E11000'), { code: 11000 }))
          .mockResolvedValueOnce({ matchedCount: 1 })

        expect(await repoWith(updateOne).appendNews(1, ['줄'], NOW)).toBe(true)
        expect(updateOne).toHaveBeenCalledTimes(2)
      })

      it('다른 오류는 그대로 던지고 덧붙이지 않는다', async () => {
        const failure = new Error('연결 끊김')
        const updateOne = vi.fn<() => Promise<unknown>>().mockRejectedValue(failure)

        await expect(repoWith(updateOne).appendNews(1, ['줄'], NOW)).rejects.toBe(failure)
        expect(updateOne).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe('clearNews', () => {
    it('그 번호의 공지만 지우고, 지운 뒤 다시 쓰면 새로 시작한다', async () => {
      await seed(['우리 공지'])
      await seed(['남의 공지'], 2)

      await repo.clearNews(1)

      expect(await repo.readNews(1)).toEqual([])
      expect(await repo.readNews(2)).toEqual(['남의 공지'])
      expect(await repo.appendNews(1, ['새 공지'], LATER)).toBe(true)
      expect(await repo.readNews(1)).toEqual(['새 공지'])
    })

    it('공지가 없어도 성공한다 // post.c:329-331', async () => {
      await expect(repo.clearNews(1)).resolves.toBeUndefined()
    })
  })

  it('dissolveFamily는 그 번호의 공지만 지우고 지운 소속 행 수를 돌려준다(D5)', async () => {
    await members().insertMany([
      { _id: 'char-a', familyId: 1, status: 'member', since: NOW },
      { _id: 'char-b', familyId: 1, status: 'applicant', since: NOW },
      { _id: 'char-c', familyId: 2, status: 'member', since: NOW },
    ])
    await seed(['우리 공지'])
    await seed(['남의 공지'], 2)

    expect(await repo.dissolveFamily(1, LATER)).toBe(2)

    expect(await repo.readNews(1)).toEqual([])
    expect(await repo.readNews(2)).toEqual(['남의 공지'])
  })
})
