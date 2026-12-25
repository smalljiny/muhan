import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import {
  CHAR_ID,
  NOW,
  OTHER_ID,
  SEER_ID,
  observed,
  otherActor,
  ruleError,
  settle,
  setupBoard,
  storedPost,
} from './board.testutil.js'

/**
 * 게시판 명령 핸들러 — 명령별 판정 순서(room-bulletin-boards 스펙 §3.3, 계획 Story 5).
 *
 * 쓰기 시작은 동기로 답하고, 저장소가 필요한 단계는 직렬 레인에서 돌려 `sendToCharacter`로 답한다.
 * 기대 문구는 원문 리터럴이다(구현 상수로 만들지 않는다).
 */

const list = (id = 'b1'): ClientCommand => ({ type: 'board:list', id })
const compose = (id = 'b1'): ClientCommand => ({ type: 'board:compose', id })
const post = (title: string, lines: string[], id = 'b1'): ClientCommand => ({
  type: 'board:post',
  title,
  lines,
  id,
})
const read = (number: number, id = 'b1'): ClientCommand => ({ type: 'board:read', number, id })
const del = (number: number, id = 'b1'): ClientCommand => ({ type: 'board:delete', number, id })

describe('board:compose — 저장소 없이 동기', () => {
  it('board.c:218 게시판이 없으면 noBoard, 관찰자 통지 없음', async () => {
    const h = setupBoard({ board: null })

    expect(h.run(compose())).toEqual(ruleError('이곳에는 게시판이 없습니다.'))
    await settle()
    expect(h.sentTo(OTHER_ID)).toEqual([])
  })

  it('board.c:222 통지 뒤 type 검사 — 표 밖 게시판은 통지가 나가고 invalidBoard', () => {
    const h = setupBoard({ board: { type: 99 } })

    expect(h.run(compose())).toEqual(ruleError('잘못된 게시판입니다.'))
    expect(h.sentTo(OTHER_ID)).toEqual([observed('write')])
  })

  it('통과하면 관찰자에게 write 통지 뒤 board:composing 반환, 저장소 호출 0회', () => {
    const h = setupBoard()

    expect(h.run(compose())).toEqual({ type: 'board:composing' })
    expect(h.sentTo(OTHER_ID)).toEqual([observed('write')])
    expect(h.sentTo(SEER_ID)).toEqual([observed('write')])
    expect(Object.values(h.store).every((m) => m.mock.calls.length === 0)).toBe(true)
  })
})

describe('board:list', () => {
  it('board.c:105 게시판이 없으면 noBoard 반환, 통지 없음', () => {
    const h = setupBoard({ board: null })

    expect(h.run(list())).toEqual(ruleError('이곳에는 게시판이 없습니다.'))
    expect(h.sentTo(OTHER_ID)).toEqual([])
  })

  it('board.c:109 통지 → type 검사 순서', () => {
    const h = setupBoard({ board: { type: 117 } })

    expect(h.run(list())).toEqual(ruleError('잘못된 게시판입니다.'))
    expect(h.sentTo(OTHER_ID)).toEqual([observed('list')])
    expect(h.store.listPosts).not.toHaveBeenCalled()
  })

  it('결과 board:listing은 sendToCharacter로 온다 — 비-DM은 삭제 글을 보지 않는다', async () => {
    const h = setupBoard({
      posts: [storedPost({ number: 2 }), storedPost({ _id: '100:3', number: 3, readnum: -1 })],
    })

    expect(h.run(list())).toBeUndefined()
    await settle()

    const events = h.sentTo()
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'board:listing', entries: [{ number: 2 }] })
    expect(h.store.listPosts).toHaveBeenCalledWith(100, { includeDeleted: false, limit: 100 })
  })

  it('DM(class 12)은 삭제 글까지 본다', async () => {
    const h = setupBoard({ actorClass: 12 })

    h.run(list())
    await settle()

    expect(h.store.listPosts).toHaveBeenCalledWith(100, { includeDeleted: true, limit: 100 })
  })
})

describe('board:post', () => {
  it('시작 없이 와도 게이트가 선다 — 게시판이 없으면 noBoard, insertPost 없음(OQ2)', async () => {
    const h = setupBoard({ board: null })

    expect(h.run(post('제목', ['줄']))).toEqual(ruleError('이곳에는 게시판이 없습니다.'))
    await settle()
    expect(h.store.allocateNumber).not.toHaveBeenCalled()
    expect(h.store.insertPost).not.toHaveBeenCalled()
  })

  it('표 밖 type이면 invalidBoard', () => {
    const h = setupBoard({ board: { type: 130 } })

    expect(h.run(post('제목', ['줄']))).toEqual(ruleError('잘못된 게시판입니다.'))
  })

  it('확정은 번호를 발급해 저장하고 board:posted, 관찰자 통지 없음', async () => {
    const h = setupBoard({ board: { type: 107, special: 7 } })

    expect(h.run(post('알림', ['첫 줄', '']))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'board:posted' }])
    expect(h.postsOf(107)).toEqual([
      expect.objectContaining({
        number: 2,
        authorId: CHAR_ID,
        authorName: '철수',
        postedAt: NOW,
        title: '알림',
        lines: ['첫 줄', ''],
      }),
    ])
    expect(h.sentTo(OTHER_ID)).toEqual([])
  })

  it('번호를 다 쓴 게시판은 명령의 id를 실어 까닭을 답하고 저장하지 않는다(#361)', async () => {
    const h = setupBoard()
    h.store.allocateNumber.mockResolvedValueOnce(1000000)

    expect(h.run(post('제목', ['줄'], 'b7'))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([ruleError('이 게시판에는 더 이상 글을 쓸 수 없습니다.', 'b7')])
    expect(h.store.insertPost).not.toHaveBeenCalled()
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('board:read', () => {
  it('magic1.c:369 게시판이 없으면 readWhat', () => {
    const h = setupBoard({ board: null })

    expect(h.run(read(2))).toEqual(ruleError('무엇을 읽습니까?'))
  })

  it('board.c:340 표 밖 type이면 invalidBoard, 통지 없음', () => {
    const h = setupBoard({ board: { type: 99 } })

    expect(h.run(read(2))).toEqual(ruleError('잘못된 게시판입니다.'))
    expect(h.sentTo(OTHER_ID)).toEqual([])
  })

  it('board.c:353 없는 번호는 outOfRange, 통지 없음', async () => {
    const h = setupBoard()

    expect(h.run(read(5))).toBeUndefined()
    await settle()

    expect(h.sentTo()).toEqual([ruleError('범위에 벗어나는 게시물입니다.')])
    expect(h.sentTo(OTHER_ID)).toEqual([])
  })

  it('board.c:358 비-DM의 삭제 글은 deletedPost, 통지 없음', async () => {
    const h = setupBoard({ posts: [storedPost({ readnum: -1 })] })

    h.run(read(2))
    await settle()

    expect(h.sentTo()).toEqual([ruleError('삭제된 게시물입니다.')])
    expect(h.sentTo(OTHER_ID)).toEqual([])
  })

  it('통과하면 관찰자 read 통지 뒤 증가 전 readnum의 board:article', async () => {
    const h = setupBoard({ posts: [storedPost({ readnum: 4 })] })

    h.run(read(2))
    await settle()

    expect(h.sentTo(OTHER_ID)).toEqual([observed('read')])
    expect(h.sentTo()).toEqual([
      expect.objectContaining({ type: 'board:article', number: 2, readnum: 4, lines: ['본문'] }),
    ])
    expect(h.postsOf(100)[0]?.readnum).toBe(5)
  })
})

describe('board:delete', () => {
  it('board.c:402 비-DM의 1번은 게시판 해석 전에 deleteUsage(게시판 없는 방에서도)', () => {
    const h = setupBoard({ board: null })

    expect(h.run(del(1))).toEqual(ruleError('사용법: 게시판 <번호> 글삭제'))
  })

  it('board.c:411 special 7 게시판에서는 noBoard', () => {
    const h = setupBoard({ board: { type: 107, special: 7 } })

    expect(h.run(del(2))).toEqual(ruleError('이곳에는 게시판이 없습니다.'))
  })

  it('DM의 1번은 사용법 거부 없이 저장소 단계로 간다', async () => {
    const h = setupBoard({ actorClass: 12 })

    expect(h.run(del(1))).toBeUndefined()
    await settle()
    expect(h.sentTo()).toEqual([ruleError('범위에 벗어나는 게시물입니다.')])
  })

  it('board.c:440 남의 글은 noPermission', async () => {
    const h = setupBoard({ posts: [storedPost()] })

    h.run(del(2))
    await settle()
    expect(h.sentTo()).toEqual([ruleError('당신에게는 삭제할 권한이 없습니다.')])
    expect(h.store.deletePost).not.toHaveBeenCalled()
  })

  it('자기 글은 삭제되고 다시 치면 deletedPost, 관찰자 통지 없음', async () => {
    const h = setupBoard({ posts: [storedPost({ authorId: OTHER_ID })] })

    h.run(del(2), otherActor)
    await settle()
    h.run(del(2, 'b2'), otherActor)
    await settle()

    expect(h.sentTo(OTHER_ID)).toEqual([
      { type: 'board:deleted' },
      ruleError('삭제된 게시물입니다.', 'b2'),
    ])
    expect(h.postsOf(100)[0]?.readnum).toBe(-1)
    expect(h.sentTo(CHAR_ID)).toEqual([])
  })
})
