import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { Db } from 'mongodb'
import { BoardRepository, type BoardPostInsert } from './boardRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import type { BoardStore } from '../board/boardStore.js'

const BASE_TIME = Date.UTC(2026, 11, 21, 0, 0, 0)

/** 테스트용 유효 글 입력 팩토리. */
function makePost(overrides: Partial<BoardPostInsert> = {}): BoardPostInsert {
  return {
    board: 100,
    number: 2,
    authorId: 'char-a',
    authorName: '철수',
    postedAt: new Date(BASE_TIME),
    title: '첫 글',
    lines: ['안녕하세요.', ''],
    ...overrides,
  }
}

describe('BoardRepository (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: BoardRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_board_repo_test')
    db = harness.db
    repo = new BoardRepository(db)
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('boardPosts').deleteMany({})
    await db.collection('boardCounters').deleteMany({})
  })

  /** readnum을 직접 지정한 글을 넣는다(삭제 상태 시드용). */
  async function seed(number: number, readnum: number, board = 100): Promise<void> {
    await repo.insertPost(makePost({ board, number, title: `글${number}` }))
    await db.collection('boardPosts').updateOne({ _id: `${board}:${number}` } as never, {
      $set: { readnum },
    })
  }

  it('BoardRepository는 BoardStore 계약을 만족한다(부팅이 인스턴스를 그대로 싣는다)', () => {
    const store: BoardStore = repo
    expect(typeof store.allocateNumber).toBe('function')
  })

  describe('init', () => {
    it('두 번 호출해도 성공하고 { board: 1, number: -1 } unique 인덱스가 하나다', async () => {
      await repo.init()
      await repo.init()

      const indexes = (await db.collection('boardPosts').listIndexes().toArray()) as Array<{
        key: Record<string, number>
        unique?: boolean
      }>
      const matching = indexes.filter(
        (index) => JSON.stringify(index.key) === JSON.stringify({ board: 1, number: -1 }),
      )
      expect(matching).toHaveLength(1)
      expect(matching[0]?.unique).toBe(true)
    })
  })

  describe('allocateNumber', () => {
    it('첫 번호는 2, 둘째는 3이다(D3)', async () => {
      expect(await repo.allocateNumber(100)).toBe(2)
      expect(await repo.allocateNumber(100)).toBe(3)
    })

    it('게시판마다 따로 2에서 시작한다', async () => {
      await repo.allocateNumber(100)
      await repo.allocateNumber(100)
      expect(await repo.allocateNumber(101)).toBe(2)
    })

    it('동시 발급 10개가 서로 다른 2~11이다', async () => {
      const numbers = await Promise.all(Array.from({ length: 10 }, () => repo.allocateNumber(100)))
      expect([...numbers].sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    })
  })

  describe('insertPost', () => {
    it('_id는 <board>:<number>, schemaVersion 1, lineCount는 실제 줄 수, readnum 0이다(D13)', async () => {
      await repo.insertPost(makePost({ board: 105, number: 7, lines: ['a', 'b', 'c'] }))

      const raw = await db.collection('boardPosts').findOne({ _id: '105:7' } as never)
      expect(raw).not.toBeNull()
      expect(raw?.schemaVersion).toBe(1)
      expect(raw?.lineCount).toBe(3)
      expect(raw?.readnum).toBe(0)
      expect(raw?.board).toBe(105)
      expect(raw?.number).toBe(7)
    })

    it('본문 0줄도 넣는다(lineCount 0)', async () => {
      await repo.insertPost(makePost({ lines: [] }))
      expect((await repo.findPost(100, 2))?.lineCount).toBe(0)
    })

    it('같은 (board, number) 두 번째 삽입은 duplicate key로 reject한다', async () => {
      await repo.insertPost(makePost())
      await expect(repo.insertPost(makePost({ title: '다른 글' }))).rejects.toThrow(/duplicate key/)
    })

    it.each([
      ['제목 41바이트', { title: '가'.repeat(20) + 'a' }],
      ['빈 제목', { title: '' }],
      ['줄 101개', { lines: Array.from({ length: 101 }, () => 'x') }],
      ['줄 256바이트', { lines: ['a'.repeat(256)] }],
      ['authorName 빈 문자열', { authorName: '' }],
      ['authorName 41자', { authorName: 'a'.repeat(41) }],
      ['authorId 빈 문자열', { authorId: '' }],
      ['board 117', { board: 117 }],
      ['number 0', { number: 0 }],
      ['number 1000000', { number: 1_000_000 }],
      ['모르는 키', { extra: 1 }],
    ] as const)('경계 스키마 위반(%s)은 쓰기 전에 거부한다', async (_label, overrides) => {
      await expect(
        repo.insertPost(makePost(overrides as Partial<BoardPostInsert>)),
      ).rejects.toThrow()
      expect(await db.collection('boardPosts').countDocuments()).toBe(0)
    })

    it('경계값(제목 40바이트·줄 100개·줄 255바이트·이름 40자)은 통과한다', async () => {
      await repo.insertPost(
        makePost({
          title: '가'.repeat(20),
          lines: Array.from({ length: 100 }, () => 'a'.repeat(255)),
          authorName: 'a'.repeat(40),
        }),
      )
      expect((await repo.findPost(100, 2))?.lineCount).toBe(100)
    })

    it('금지 문자가 든 제목·줄·이름도 허용한다(#338 — 구조·길이만)', async () => {
      await repo.insertPost(
        makePost({ title: '제\u0007목', lines: ['줄\u0007'], authorName: '철\u0007수' }),
      )
      const post = await repo.findPost(100, 2)
      expect(post?.title).toBe('제\u0007목')
      expect(post?.lines).toEqual(['줄\u0007'])
      expect(post?.authorName).toBe('철\u0007수')
    })
  })

  describe('listPosts', () => {
    it('number 내림차순이고 readnum < 0 행을 뺀다', async () => {
      await seed(2, 0)
      await seed(3, -1)
      await seed(4, 5)
      await seed(2, 0, 101)

      const posts = await repo.listPosts(100, { includeDeleted: false, limit: 100 })
      expect(posts.map((post) => post.number)).toEqual([4, 2])
    })

    it('limit은 제외 뒤 개수 기준이다', async () => {
      await seed(2, 0)
      await seed(3, 0)
      await seed(4, -2)
      await seed(5, 0)

      const posts = await repo.listPosts(100, { includeDeleted: false, limit: 2 })
      expect(posts.map((post) => post.number)).toEqual([5, 3])
    })

    it('includeDeleted: true면 음수 행도 포함한다', async () => {
      await seed(2, 0)
      await seed(3, -1)

      const posts = await repo.listPosts(100, { includeDeleted: true, limit: 100 })
      expect(posts.map((post) => [post.number, post.readnum])).toEqual([
        [3, -1],
        [2, 0],
      ])
    })

    it('글이 없으면 빈 배열이다', async () => {
      expect(await repo.listPosts(100, { includeDeleted: true, limit: 100 })).toEqual([])
    })
  })

  describe('findPost', () => {
    it('있는 번호는 문서, 없는 번호는 null이다', async () => {
      await repo.insertPost(makePost())
      const post = await repo.findPost(100, 2)
      expect(post).toMatchObject({
        _id: '100:2',
        board: 100,
        number: 2,
        authorId: 'char-a',
        authorName: '철수',
        postedAt: new Date(BASE_TIME),
        lineCount: 2,
        readnum: 0,
        title: '첫 글',
        lines: ['안녕하세요.', ''],
      })
      expect(await repo.findPost(100, 3)).toBeNull()
      expect(await repo.findPost(101, 2)).toBeNull()
    })
  })

  describe('readAndCount', () => {
    it.each([false, true])(
      '갱신 전 문서를 돌려주고 readnum ≥ 0이면 +1 한다(includeDeleted: %s)',
      async (includeDeleted) => {
        await seed(2, 4)
        const before = await repo.readAndCount(100, 2, { includeDeleted })
        expect(before?.readnum).toBe(4)
        expect((await repo.findPost(100, 2))?.readnum).toBe(5)
      },
    )

    it('지운 글을 포함해 세면 readnum < 0에서 −1 한다', async () => {
      await seed(2, -3)
      const before = await repo.readAndCount(100, 2, { includeDeleted: true })
      expect(before?.readnum).toBe(-3)
      expect((await repo.findPost(100, 2))?.readnum).toBe(-4)
    })

    it('지운 글을 빼고 세면 null이고 readnum이 그대로다', async () => {
      await seed(2, -3)
      expect(await repo.readAndCount(100, 2, { includeDeleted: false })).toBeNull()
      expect((await repo.findPost(100, 2))?.readnum).toBe(-3)
    })

    it('동시 10개 읽기는 정확히 +10이다', async () => {
      await seed(2, 0)
      const results = await Promise.all(
        Array.from({ length: 10 }, () => repo.readAndCount(100, 2, { includeDeleted: false })),
      )
      expect(results.map((post) => post?.readnum).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
      ])
      expect((await repo.findPost(100, 2))?.readnum).toBe(10)
    })

    it.each([false, true])('없는 번호는 null이다(includeDeleted: %s)', async (includeDeleted) => {
      expect(await repo.readAndCount(100, 9, { includeDeleted })).toBeNull()
    })
  })

  describe('deletePost', () => {
    it.each([
      [0, -1],
      [5, -5],
    ])('조회수 %i → %i, 갱신 뒤 문서를 돌려준다', async (readnum, deleted) => {
      await seed(2, readnum)
      expect((await repo.deletePost(100, 2))?.readnum).toBe(deleted)
      expect((await repo.findPost(100, 2))?.readnum).toBe(deleted)
    })

    it.each([-1, -5])('이미 지운 글(%i)은 null이고 값이 그대로다', async (readnum) => {
      await seed(2, readnum)
      expect(await repo.deletePost(100, 2)).toBeNull()
      expect((await repo.findPost(100, 2))?.readnum).toBe(readnum)
    })

    it('없는 번호는 null이고 다른 글을 바꾸거나 새로 만들지 않는다', async () => {
      await seed(2, 5)
      expect(await repo.deletePost(100, 9)).toBeNull()
      expect((await repo.findPost(100, 2))?.readnum).toBe(5)
      expect(await db.collection('boardPosts').countDocuments()).toBe(1)
    })

    it('같은 글을 동시에 두 번 지우면 하나만 성공하고 글은 지워진 채다', async () => {
      await seed(2, 5)
      const results = await Promise.all([repo.deletePost(100, 2), repo.deletePost(100, 2)])
      expect(results.filter((post) => post !== null).map((post) => post.readnum)).toEqual([-5])
      expect((await repo.findPost(100, 2))?.readnum).toBe(-5)
    })
  })

  describe('필터 인자 검증(operator 주입 경로 없음)', () => {
    const badNumbers: unknown[] = [0, -1, 2.5, '2', { $gt: 0 }, 1_000_000]
    const badBoards: unknown[] = [99, 117, 119, 121, '100', { $ne: 0 }, 100.5]

    it.each(badNumbers)('number %j는 DB 호출 전에 throw한다', async (number) => {
      await seed(2, 0)
      const n = number as number
      await expect(repo.findPost(100, n)).rejects.toThrow()
      await expect(repo.readAndCount(100, n, { includeDeleted: true })).rejects.toThrow()
      await expect(repo.deletePost(100, n)).rejects.toThrow()
      expect((await repo.findPost(100, 2))?.readnum).toBe(0)
    })

    it.each(badBoards)('board %j는 DB 호출 전에 throw한다', async (board) => {
      await seed(2, 0)
      const b = board as number
      await expect(repo.allocateNumber(b)).rejects.toThrow()
      await expect(repo.listPosts(b, { includeDeleted: true, limit: 10 })).rejects.toThrow()
      await expect(repo.findPost(b, 2)).rejects.toThrow()
      await expect(repo.readAndCount(b, 2, { includeDeleted: true })).rejects.toThrow()
      await expect(repo.deletePost(b, 2)).rejects.toThrow()
      expect(await db.collection('boardCounters').countDocuments()).toBe(0)
      expect((await repo.findPost(100, 2))?.readnum).toBe(0)
    })

    it.each([
      undefined,
      {},
      { includeDeleted: 'false' },
      { includeDeleted: { $ne: 0 } },
    ] as unknown[])('readAndCount 옵션 %j는 갱신 전에 throw한다', async (options) => {
      await seed(2, 0)
      await expect(
        repo.readAndCount(100, 2, options as { includeDeleted: boolean }),
      ).rejects.toThrow()
      expect((await repo.findPost(100, 2))?.readnum).toBe(0)
    })

    it.each([0, -1, 1.5, 101, '5'] as unknown[])(
      'listPosts limit %j는 throw한다',
      async (limit) => {
        await expect(
          repo.listPosts(100, { includeDeleted: false, limit: limit as number }),
        ).rejects.toThrow()
      },
    )
  })
})
