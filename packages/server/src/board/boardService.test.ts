import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema } from 'shared'
import type { BoardPostInput, BoardStore, StoredBoardPost } from './boardStore.js'
import {
  deleteBoardPost,
  listBoard,
  normalizeBoardName,
  postBoard,
  readBoardPost,
  toArticle,
  toListingEntry,
  type BoardActor,
} from './boardService.js'

/**
 * 게시판 흐름(저장소 단계) — 가짜 BoardStore(메모리 Map, 호출 기록)로 고정한다.
 * 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/board.c | sed -n '1,460p'`.
 * 기대 문구는 리터럴로 적는다(구현 상수를 import하지 않는다).
 */

const OUT_OF_RANGE = '범위에 벗어나는 게시물입니다.'
const DELETED_POST = '삭제된 게시물입니다.'
const NO_PERMISSION = '당신에게는 삭제할 권한이 없습니다.'
const BOARD_FULL = '이 게시판에는 더 이상 글을 쓸 수 없습니다.'

interface FakeStore extends BoardStore {
  readonly calls: { method: string; args: unknown[] }[]
  readonly posts: Map<string, StoredBoardPost>
  count(method: string): number
}

function fakeStore(seed: StoredBoardPost[] = []): FakeStore {
  const calls: { method: string; args: unknown[] }[] = []
  const posts = new Map(seed.map((post) => [post._id, post]))
  let seq = 0
  const record = (method: string, args: unknown[]): void => {
    calls.push({ method, args })
  }
  const key = (board: number, number: number): string => `${board}:${number}`
  const update = (board: number, number: number, readnum: number): StoredBoardPost | null => {
    const post = posts.get(key(board, number))
    if (post === undefined) return null
    const next = { ...post, readnum }
    posts.set(post._id, next)
    return next
  }
  return {
    calls,
    posts,
    count: (method) => calls.filter((call) => call.method === method).length,
    allocateNumber: (board) => {
      record('allocateNumber', [board])
      seq += 1
      return Promise.resolve(seq + 1)
    },
    insertPost: (post: BoardPostInput) => {
      record('insertPost', [post])
      const id = key(post.board, post.number)
      posts.set(id, { ...post, _id: id, lineCount: post.lines.length, readnum: 0 })
      return Promise.resolve()
    },
    listPosts: (board, query) => {
      record('listPosts', [board, query])
      const list = [...posts.values()]
        .filter((post) => post.board === board && (query.includeDeleted || post.readnum >= 0))
        .sort((a, b) => b.number - a.number)
        .slice(0, query.limit)
      return Promise.resolve(list)
    },
    findPost: (board, number) => {
      record('findPost', [board, number])
      return Promise.resolve(posts.get(key(board, number)) ?? null)
    },
    readAndCount: (board, number, query) => {
      record('readAndCount', [board, number, query])
      const before = posts.get(key(board, number)) ?? null
      if (before === null || (!query.includeDeleted && before.readnum < 0)) {
        return Promise.resolve(null)
      }
      update(board, number, before.readnum < 0 ? before.readnum - 1 : before.readnum + 1)
      return Promise.resolve(before)
    },
    deletePost: (board, number) => {
      record('deletePost', [board, number])
      const post = posts.get(key(board, number))
      if (post === undefined || post.readnum < 0) return Promise.resolve(null)
      return Promise.resolve(update(board, number, post.readnum === 0 ? -1 : -post.readnum))
    },
  }
}

/** 첫 `findPost`가 답한 직후 저장소의 상태를 바꾼다 — 조회와 갱신 사이에 끼어든 다른 캐릭터의 명령. */
function changeAfterFind(store: FakeStore, change: () => unknown): void {
  const realFind = store.findPost.bind(store)
  store.findPost = async (board, number) => {
    const found = await realFind(board, number)
    store.findPost = realFind
    await change()
    return found
  }
}

const POSTED_AT = new Date('2026-12-21T05:00:00.000Z')
const NOW = new Date('2026-12-21T06:00:00.000Z')

function post(number: number, overrides: Partial<StoredBoardPost> = {}): StoredBoardPost {
  const lines = overrides.lines ?? ['첫 줄', '  들여쓴 줄']
  return {
    _id: `100:${number}`,
    board: 100,
    number,
    authorId: 'c-author',
    authorName: '철수',
    postedAt: POSTED_AT,
    lineCount: lines.length,
    readnum: 0,
    title: '공지',
    lines,
    ...overrides,
  }
}

const AUTHOR: BoardActor = { id: 'c-author', name: '철수', isDm: false }
const READER: BoardActor = { id: 'c-reader', name: '영희', isDm: false }
const DM_ACTOR: BoardActor = { id: 'c-dm', name: '운영자', isDm: true }

describe('listBoard', () => {
  it('비-DM은 삭제 글을 빼고(board.c:145-146) limit 100으로 조회한다', async () => {
    const store = fakeStore([post(2), post(3, { readnum: -1 }), post(4)])
    const result = await listBoard(store, 100, READER)
    expect(store.calls).toEqual([
      { method: 'listPosts', args: [100, { includeDeleted: false, limit: 100 }] },
    ])
    expect(
      result.ok &&
        result.event.type === 'board:listing' &&
        result.event.entries.map((e) => e.number),
    ).toEqual([4, 2])
  })

  it('DM은 삭제 글을 포함해 조회한다', async () => {
    // board.c:145 — class < DM만 readnum < 0 행을 건너뛴다
    const store = fakeStore([post(2), post(3, { readnum: -1 })])
    const result = await listBoard(store, 100, DM_ACTOR)
    expect(store.calls[0]?.args[1]).toEqual({ includeDeleted: true, limit: 100 })
    expect(
      result.ok &&
        result.event.type === 'board:listing' &&
        result.event.entries.map((e) => e.number),
    ).toEqual([3, 2])
  })

  it('0행이면 빈 목록 이벤트다(문구는 클라이언트, board.c:125-126)', async () => {
    expect(await listBoard(fakeStore(), 100, READER)).toEqual({
      ok: true,
      event: { type: 'board:listing', entries: [] },
    })
  })

  it('목록 행은 번호·올린이·epoch ms·줄수·조회·제목이다', async () => {
    // board.c:156-159 — 번호·올린이·월/일·줄수·조회·제목
    const result = await listBoard(fakeStore([post(2, { readnum: 7 })]), 100, READER)
    expect(result).toEqual({
      ok: true,
      event: {
        type: 'board:listing',
        entries: [
          {
            number: 2,
            author: '철수',
            postedAt: 1797829200000,
            lineCount: 2,
            readnum: 7,
            title: '공지',
          },
        ],
      },
    })
  })
})

describe('postBoard', () => {
  it('번호 발급 → 삽입 → board:posted 순서다(board.c:284-310)', async () => {
    const store = fakeStore()
    const result = await postBoard(store, 101, AUTHOR, { title: '제목', lines: ['가', ''] }, NOW)
    expect(store.calls.map((call) => call.method)).toEqual(['allocateNumber', 'insertPost'])
    expect(store.calls[1]?.args[0]).toEqual({
      board: 101,
      number: 2,
      authorId: 'c-author',
      authorName: '철수',
      postedAt: NOW,
      title: '제목',
      lines: ['가', ''],
    })
    expect(store.posts.get('101:2')?.readnum).toBe(0)
    expect(result).toEqual({ ok: true, event: { type: 'board:posted' } })
  })

  it('줄 0개도 저장한다(원본 `.`만 친 경우도 레코드를 쓴다, board.c:284-306)', async () => {
    const store = fakeStore()
    expect(await postBoard(store, 100, AUTHOR, { title: '빈 글', lines: [] }, NOW)).toEqual({
      ok: true,
      event: { type: 'board:posted' },
    })
    expect(store.count('insertPost')).toBe(1)
    expect(store.posts.get('100:2')?.lineCount).toBe(0)
  })

  it('마지막 번호 999999는 저장한다', async () => {
    const store = fakeStore()
    store.allocateNumber = () => Promise.resolve(999999)
    expect(await postBoard(store, 100, AUTHOR, { title: 't', lines: [] }, NOW)).toEqual({
      ok: true,
      event: { type: 'board:posted' },
    })
    expect([...store.posts.keys()]).toEqual(['100:999999'])
  })

  it('번호가 999999를 넘으면 저장하지 않고 까닭을 답한다 — 그 뒤의 번호도 같다(#361)', async () => {
    const store = fakeStore()
    const allocateNumber = vi
      .fn<BoardStore['allocateNumber']>()
      .mockResolvedValueOnce(1000000)
      .mockResolvedValueOnce(1000001)
    store.allocateNumber = allocateNumber
    const draft = { title: 't', lines: ['가'] }
    const full = { ok: false, message: BOARD_FULL }

    expect(await postBoard(store, 100, AUTHOR, draft, NOW)).toEqual(full)
    expect(await postBoard(store, 100, AUTHOR, draft, NOW)).toEqual(full)
    expect(allocateNumber).toHaveBeenCalledTimes(2)
    expect(store.count('insertPost')).toBe(0)
    expect(store.posts.size).toBe(0)
  })

  it('저장소 오류는 그대로 전파한다', async () => {
    const store = fakeStore()
    store.insertPost = () => Promise.reject(new Error('db down'))
    await expect(postBoard(store, 100, AUTHOR, { title: 't', lines: [] }, NOW)).rejects.toThrow(
      'db down',
    )
  })
})

describe('readBoardPost — 판정 순서', () => {
  it('없는 번호는 범위 밖이고 통지하지 않는다', async () => {
    // board.c:350-355
    const notify = vi.fn()
    const store = fakeStore([post(2)])
    expect(await readBoardPost(store, 100, 9, READER, notify)).toEqual({
      ok: false,
      message: OUT_OF_RANGE,
    })
    expect(notify).not.toHaveBeenCalled()
    expect(store.count('readAndCount')).toBe(0)
  })

  it('삭제 글은 비-DM에게 삭제된 게시물이고 통지하지 않는다', async () => {
    // board.c:359-363
    const notify = vi.fn()
    const store = fakeStore([post(2, { readnum: -3 })])
    expect(await readBoardPost(store, 100, 2, READER, notify)).toEqual({
      ok: false,
      message: DELETED_POST,
    })
    expect(notify).not.toHaveBeenCalled()
    expect(store.count('readAndCount')).toBe(0)
  })

  it('DM은 삭제 글을 읽고 조회수는 음수 쪽으로 준다', async () => {
    // board.c:359 `class<DM`, :377 readnum--
    const store = fakeStore([post(2, { readnum: -3 })])
    const result = await readBoardPost(store, 100, 2, DM_ACTOR, () => {})
    expect(result.ok && result.event.type === 'board:article' && result.event.readnum).toBe(-3)
    expect(store.posts.get('100:2')?.readnum).toBe(-4)
  })

  it('읽는 이 ≠ 올린이면 readAndCount를 부르고 증가 전 readnum으로 답한다', async () => {
    // board.c:367-382 — 머리는 증가 전 값, :376-378 증가
    const store = fakeStore([post(2, { readnum: 5 })])
    const result = await readBoardPost(store, 100, 2, READER, () => {})
    expect(store.count('readAndCount')).toBe(1)
    expect(store.posts.get('100:2')?.readnum).toBe(6)
    expect(result).toEqual({
      ok: true,
      event: {
        type: 'board:article',
        number: 2,
        author: '철수',
        postedAt: 1797829200000,
        lineCount: 2,
        readnum: 5,
        title: '공지',
        lines: ['첫 줄', '  들여쓴 줄'],
      },
    })
  })

  it('읽는 이 = 올린이면 readAndCount를 부르지 않는다(조회수 불변)', async () => {
    // board.c:376 — strcmp(upload, name)이 같으면 증가 없음(포트는 _id 비교, D6)
    const store = fakeStore([post(2, { readnum: 5 })])
    const result = await readBoardPost(store, 100, 2, AUTHOR, () => {})
    expect(store.count('readAndCount')).toBe(0)
    expect(store.posts.get('100:2')?.readnum).toBe(5)
    expect(result.ok && result.event.type === 'board:article' && result.event.readnum).toBe(5)
  })

  it('관찰자 통지는 판정 뒤, 글 조회수 갱신 전에 한 번 불린다', async () => {
    // board.c:364-365 — 삭제 판정(:359) 뒤, 출력(:367) 전
    const store = fakeStore([post(2)])
    const order: string[] = []
    const realRead = store.readAndCount.bind(store)
    store.readAndCount = (board, number, query) => {
      order.push('readAndCount')
      return realRead(board, number, query)
    }
    await readBoardPost(store, 100, 2, READER, () => order.push('notify'))
    expect(order).toEqual(['notify', 'readAndCount'])
  })

  it('비-DM 올린이도 자기 삭제 글은 삭제된 게시물이다', async () => {
    // board.c:359-363 — 삭제 판정이 올린이 판정(:376)보다 앞선다
    const store = fakeStore([post(2, { readnum: -1 })])
    expect(await readBoardPost(store, 100, 2, AUTHOR, () => {})).toEqual({
      ok: false,
      message: DELETED_POST,
    })
  })

  it('조회와 갱신 사이에 지워지면 비-DM에게 삭제된 게시물이고 조회수는 그대로다', async () => {
    // board.c:359-363 같은 문구 — 다른 캐릭터의 글삭제가 끼어든 경합
    const store = fakeStore([post(2, { readnum: 5 })])
    changeAfterFind(store, () => store.deletePost(100, 2))
    expect(await readBoardPost(store, 100, 2, READER, () => {})).toEqual({
      ok: false,
      message: DELETED_POST,
    })
    expect(store.posts.get('100:2')?.readnum).toBe(-5)
  })

  it('조회와 갱신 사이에 지워져도 DM은 글을 읽고 조회수는 음수 쪽으로 준다', async () => {
    const store = fakeStore([post(2, { readnum: 5 })])
    changeAfterFind(store, () => store.deletePost(100, 2))
    const result = await readBoardPost(store, 100, 2, DM_ACTOR, () => {})
    expect(result.ok && result.event.type === 'board:article' && result.event.readnum).toBe(-5)
    expect(store.posts.get('100:2')?.readnum).toBe(-6)
  })

  it.each([
    ['DM에게 범위 밖', DM_ACTOR, OUT_OF_RANGE],
    // 지워진 것과 가르려고 다시 읽지 않는다.
    ['비-DM에게 삭제된 게시물', READER, DELETED_POST],
  ])('조회와 갱신 사이에 글이 사라지면 %s이다', async (_label, actor, message) => {
    const store = fakeStore([post(2)])
    changeAfterFind(store, () => store.posts.delete('100:2'))
    expect(await readBoardPost(store, 100, 2, actor, () => {})).toEqual({ ok: false, message })
    expect(store.posts.has('100:2')).toBe(false)
  })
})

describe('deleteBoardPost — 판정 순서', () => {
  it('없는 번호는 범위 밖이다', async () => {
    // board.c:433-436
    const store = fakeStore()
    expect(await deleteBoardPost(store, 100, 5, AUTHOR)).toEqual({
      ok: false,
      message: OUT_OF_RANGE,
    })
    expect(store.count('deletePost')).toBe(0)
  })

  it('남의 글은 비-DM에게 권한 없음이다', async () => {
    // board.c:440-444
    const store = fakeStore([post(2)])
    expect(await deleteBoardPost(store, 100, 2, READER)).toEqual({
      ok: false,
      message: NO_PERMISSION,
    })
    expect(store.count('deletePost')).toBe(0)
  })

  it.each([
    [0, -1],
    [5, -5],
  ])('DM은 남의 글을 지운다 — %i → %i', async (readnum, deleted) => {
    // board.c:445-449
    const store = fakeStore([post(2, { readnum })])
    expect(await deleteBoardPost(store, 100, 2, DM_ACTOR)).toEqual({
      ok: true,
      event: { type: 'board:deleted' },
    })
    expect(store.posts.get('100:2')?.readnum).toBe(deleted)
  })

  it.each([
    ['올린이', '올린이', AUTHOR, AUTHOR],
    ['올린이', '운영자', AUTHOR, DM_ACTOR],
    ['운영자', '올린이', DM_ACTOR, AUTHOR],
    ['운영자', '운영자', DM_ACTOR, DM_ACTOR],
  ])(
    '%s가 지운 글을 %s가 다시 지우면 삭제된 게시물이고 값은 그대로다',
    async (_first, _second, first, second) => {
      // 원본(board.c:450-452)은 되살린다 — 포트는 막는다
      const store = fakeStore([post(2, { readnum: 5 })])
      expect((await deleteBoardPost(store, 100, 2, first)).ok).toBe(true)
      expect(store.posts.get('100:2')?.readnum).toBe(-5)

      expect(await deleteBoardPost(store, 100, 2, second)).toEqual({
        ok: false,
        message: DELETED_POST,
      })
      expect(store.posts.get('100:2')?.readnum).toBe(-5)
      expect(store.count('deletePost')).toBe(1)
    },
  )

  it('권한이 없으면 지운 글에도 권한 없음이고 값은 그대로다', async () => {
    const store = fakeStore([post(2, { readnum: -5 })])
    expect(await deleteBoardPost(store, 100, 2, READER)).toEqual({
      ok: false,
      message: NO_PERMISSION,
    })
    expect(store.posts.get('100:2')?.readnum).toBe(-5)
    expect(store.count('deletePost')).toBe(0)
  })

  it.each([
    ['올린이', AUTHOR],
    ['운영자', DM_ACTOR],
  ])(
    '조회와 갱신 사이에 다른 사람이 지우면 %s에게 삭제된 게시물이고 값은 그대로다',
    async (_label, actor) => {
      const store = fakeStore([post(2, { readnum: 5 })])
      changeAfterFind(store, () => store.deletePost(100, 2))
      expect(await deleteBoardPost(store, 100, 2, actor)).toEqual({
        ok: false,
        message: DELETED_POST,
      })
      expect(store.count('deletePost')).toBe(2)
      expect(store.posts.get('100:2')?.readnum).toBe(-5)
    },
  )

  it('조회와 갱신 사이에 글이 사라져도 삭제된 게시물이다', async () => {
    // 지워진 것과 가르려고 다시 읽지 않는다.
    const store = fakeStore([post(2)])
    changeAfterFind(store, () => store.posts.delete('100:2'))
    expect(await deleteBoardPost(store, 100, 2, AUTHOR)).toEqual({
      ok: false,
      message: DELETED_POST,
    })
    expect(store.posts.has('100:2')).toBe(false)
  })
})

describe('송출 정규화(#338·#356)', () => {
  it('제목·줄의 본문 금지 문자를 지우고 앞뒤 공백을 보존한다', () => {
    const view = toArticle(post(2, { title: ' 공\u0007지 ', lines: ['  가\u0007나  ', '\u202E'] }))
    expect(view.title).toBe(' 공지 ')
    expect(view.lines).toEqual(['  가나  ', ''])
    expect(serverEventSchema.safeParse(view).success).toBe(true)
  })

  it('41바이트 제목은 40바이트, 256바이트 줄은 255바이트로 자른다', () => {
    const view = toArticle(
      post(2, { title: `${'a'.repeat(39)}가`, lines: [`${'b'.repeat(254)}가`] }),
    )
    expect(view.title).toBe('a'.repeat(39))
    expect(view.lines).toEqual(['b'.repeat(254)])
  })

  it('올린이 이름의 이름 금지 문자(ZWJ·제어 문자)를 지운다', () => {
    expect(toListingEntry(post(2, { authorName: '철\u200D수\u0007' })).author).toBe('철수')
  })

  it('금지 문자를 지운 이름이 41자 이상이면 40자로 자른다', () => {
    expect(normalizeBoardName(`${'x'.repeat(41)}\u200B`)).toBe('x'.repeat(40))
  })

  it('서로게이트 쌍은 반으로 자르지 않는다', () => {
    expect(normalizeBoardName(`${'x'.repeat(39)}😀`)).toBe('x'.repeat(39))
  })

  it('목록 이벤트는 정규화 뒤 스키마를 통과한다', async () => {
    const store = fakeStore([post(2, { authorName: '\u200D', title: '\u0007', lines: [] })])
    const result = await listBoard(store, 100, READER)
    expect(result.ok && serverEventSchema.safeParse(result.event).success).toBe(true)
  })
})
