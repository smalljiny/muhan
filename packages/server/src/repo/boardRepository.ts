import type { Collection, Db, Filter } from 'mongodb'
import { z } from 'zod'
import {
  BOARD_LINE_MAX_BYTES,
  BOARD_LIST_LIMIT,
  BOARD_MAX_LINES,
  BOARD_NUMBER_MAX,
  BOARD_TITLE_MAX_BYTES,
  BOARD_TYPES,
  CHARACTER_NAME_MAX,
  legacyBytesSchema,
} from 'shared'
import { readLimit, READ_TIMEOUT_MS } from './readLimit.js'

const POSTS_COLLECTION = 'boardPosts'
const COUNTERS_COLLECTION = 'boardCounters'

/** 게시물 문서의 현재 schemaVersion. insertPost가 새 문서에 싣는다. */
const BOARD_POST_SCHEMA_VERSION = 1

/** 필터에 들어갈 게시판 번호 — `BOARD_TYPES`(`board.c:33-57`) 안의 정수만 통과한다. */
const boardTypeSchema = z.int().refine((board) => BOARD_TYPES.has(board), '게시판 번호가 아니다')

/** 필터에 들어갈 게시물 번호 — 1~BOARD_NUMBER_MAX 정수만 통과한다. */
const postNumberSchema = z.int().min(1).max(BOARD_NUMBER_MAX)

/** listPosts 조회 옵션. limit은 1~BOARD_LIST_LIMIT 정수. */
const listOptionsSchema = z.strictObject({
  includeDeleted: z.boolean(),
  limit: z.int().min(1).max(BOARD_LIST_LIMIT),
})

/** readAndCount 옵션. 부르는 쪽이 지운 글도 셀지를 반드시 정한다. */
const readOptionsSchema = z.strictObject({ includeDeleted: z.boolean() })

/**
 * 게시물 문서 경계 스키마(서버 전용).
 *
 * 와이어 `boardTitleSchema`·`boardLineSchema`를 재사용하지 않는다: 저장 경계는 구조·길이만 보고
 * 금지 문자를 검사하지 않는다(#338, `mailRepository` 관례). 금지 문자 정규화는 송출 단계가 맡는다.
 * authorName도 이름 금지 문자를 검사하지 않고 길이만 본다.
 *
 * `lineCount`는 실제 줄 수와 같아야 한다(원본 +1 결함은 옮기지 않는다, D13).
 */
const boardPostDocSchema = z
  .strictObject({
    _id: z.string().min(1),
    schemaVersion: z.literal(BOARD_POST_SCHEMA_VERSION),
    board: boardTypeSchema,
    number: postNumberSchema,
    authorId: z.string().min(1),
    authorName: z.string().min(1).max(CHARACTER_NAME_MAX),
    postedAt: z.date(),
    lineCount: z.int().min(0).max(BOARD_MAX_LINES),
    readnum: z.int(),
    title: legacyBytesSchema(BOARD_TITLE_MAX_BYTES, '게시물 제목').pipe(z.string().min(1)),
    lines: z.array(legacyBytesSchema(BOARD_LINE_MAX_BYTES, '게시물 줄')).max(BOARD_MAX_LINES),
  })
  .refine((doc) => doc.lineCount === doc.lines.length, 'lineCount가 줄 수와 다르다')
  .refine((doc) => doc._id === postId(doc.board, doc.number), '_id가 <board>:<number>가 아니다')

type BoardPostDoc = z.infer<typeof boardPostDocSchema>

/** 저장소가 돌려주는 게시물 한 개. */
export type BoardPost = Readonly<Omit<BoardPostDoc, 'schemaVersion'>>

/** insertPost 입력 — `_id`·`schemaVersion`·`lineCount`·`readnum`은 저장소가 채운다. */
export type BoardPostInsert = Omit<BoardPostDoc, '_id' | 'schemaVersion' | 'lineCount' | 'readnum'>

/** listPosts 조회 옵션. */
export type BoardListOptions = z.infer<typeof listOptionsSchema>

/** readAndCount 옵션. */
export type BoardReadOptions = z.infer<typeof readOptionsSchema>

interface BoardCounterDoc {
  _id: number
  seq: number
}

function postId(board: number, number: number): string {
  return `${board}:${number}`
}

function toPost(raw: unknown): BoardPost {
  const { schemaVersion: _schemaVersion, ...post } = boardPostDocSchema.parse(raw)
  return post
}

/**
 * 조회수 갱신 파이프라인 — readnum ≥ 0이면 +1, 음수(삭제)면 −1(`board.c` 읽기의 부호 규칙).
 * 단일 문서 원자 갱신이라 동시 읽기도 증분을 잃지 않는다.
 */
const READ_COUNT_PIPELINE = [
  {
    $set: {
      readnum: {
        $cond: [
          { $lt: ['$readnum', 0] },
          { $subtract: ['$readnum', 1] },
          { $add: ['$readnum', 1] },
        ],
      },
    },
  },
]

/** 삭제 파이프라인 — 0이면 −1, 아니면 부호를 뒤집는다. 필터가 지우지 않은 글(readnum ≥ 0)만 고른다. */
const DELETE_PIPELINE = [
  {
    $set: {
      readnum: { $cond: [{ $eq: ['$readnum', 0] }, -1, { $multiply: ['$readnum', -1] }] },
    },
  },
]

/**
 * 방 게시판 영속 저장소 — 글 하나 = `boardPosts` 문서 하나(room-bulletin-boards D2·D3, 스펙 §3.5).
 *
 * 원본은 게시판 색인 파일에 레코드를 이어 쓰고 글 수 + 1로 번호를 매겼으며, 삭제·정리에
 * 셸 `mv -f` 호출을 썼다(`board.c`). 포트는 `boardCounters` 원자 증가로 번호를 발급하고,
 * 조회수 갱신과 삭제를 파이프라인 `findOneAndUpdate` 한 번으로 한다. 이름이 파일 경로나 셸 명령에
 * 닿지 않는다(전역 불변식 6).
 *
 * 쓰기는 SaveEngine 밖에서 즉시 하고, 넣기 전에 경계 스키마로 검증한다(`mailRepository` 관례).
 * 필터 인자 `board`·`number`는 DB 호출 전에 정수·범위를 검증해 operator 객체가 필터로 가지 않는다.
 */
export class BoardRepository {
  constructor(
    private readonly db: Db,
    private readonly readTimeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  private get posts(): Collection<BoardPostDoc> {
    return this.db.collection<BoardPostDoc>(POSTS_COLLECTION)
  }

  private get counters(): Collection<BoardCounterDoc> {
    return this.db.collection<BoardCounterDoc>(COUNTERS_COLLECTION)
  }

  private postFilter(board: number, number: number): Filter<BoardPostDoc> {
    return { _id: postId(boardTypeSchema.parse(board), postNumberSchema.parse(number)) }
  }

  /** `{ board: 1, number: -1 }` unique 인덱스를 보장한다. createIndex는 멱등이다. */
  async init(): Promise<void> {
    await this.posts.createIndex({ board: 1, number: -1 }, { unique: true })
  }

  /**
   * 게시판의 다음 글 번호를 원자적으로 발급한다. 카운터 `seq`는 발급한 개수이고 번호는
   * `seq + 1`이라 첫 번호가 2다(원본 첫 글 번호, D3 — 계획 "스펙과 다르게 판단한 점" 3).
   * 발급 뒤 삽입이 실패하면 그 번호는 빈다. `BOARD_NUMBER_MAX`를 넘은 번호도 그대로 돌려준다.
   * `postBoard`가 저장하지 않고 까닭을 답하며, `insertPost`의 경계 스키마가 마지막으로 거부한다
   * (게시판당 글 999998개 한계).
   */
  async allocateNumber(board: number): Promise<number> {
    const counter = await this.counters.findOneAndUpdate(
      { _id: boardTypeSchema.parse(board) },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    )
    // upsert+returnDocument:'after'는 항상 문서를 돌려주지만 드라이버 타입은 nullable이다.
    if (counter === null) throw new Error(`게시판 ${board} 번호 카운터를 얻지 못했다`)
    return counter.seq + 1
  }

  /** 글 하나를 검증한 뒤 바로 넣는다. 같은 (board, number)는 duplicate key로 reject된다. */
  async insertPost(post: BoardPostInsert): Promise<void> {
    const doc = boardPostDocSchema.parse({
      ...post,
      _id: postId(post.board, post.number),
      schemaVersion: BOARD_POST_SCHEMA_VERSION,
      lineCount: post.lines.length,
      readnum: 0,
    })
    await this.posts.insertOne(doc)
  }

  /** 게시판 글을 number 내림차순으로 limit개까지. includeDeleted가 false면 readnum < 0을 뺀다. */
  async listPosts(board: number, options: BoardListOptions): Promise<BoardPost[]> {
    const validBoard = boardTypeSchema.parse(board)
    const { includeDeleted, limit } = listOptionsSchema.parse(options)
    const filter: Filter<BoardPostDoc> = includeDeleted
      ? { board: validBoard }
      : { board: validBoard, readnum: { $gte: 0 } }
    const docs = await this.posts
      .find(filter, readLimit(this.readTimeoutMs))
      .sort({ number: -1 })
      .limit(limit)
      .toArray()
    return docs.map(toPost)
  }

  /** 글 하나를 찾는다. 없으면 null. */
  async findPost(board: number, number: number): Promise<BoardPost | null> {
    const doc = await this.posts.findOne(
      this.postFilter(board, number),
      readLimit(this.readTimeoutMs),
    )
    return doc === null ? null : toPost(doc)
  }

  /**
   * 조회수를 원자 갱신하고 갱신 **전** 문서를 돌려준다. includeDeleted가 false면 readnum < 0인 글을
   * 갱신 필터에서 뺀다. 맞는 글이 없으면 아무것도 쓰지 않고 null. 저장 문서가 경계 스키마를 어기면
   * 갱신은 반영된 채 throw한다(deletePost도 같다, mailRepository 관례).
   */
  async readAndCount(
    board: number,
    number: number,
    options: BoardReadOptions,
  ): Promise<BoardPost | null> {
    const post = this.postFilter(board, number)
    const { includeDeleted } = readOptionsSchema.parse(options)
    const filter: Filter<BoardPostDoc> = includeDeleted ? post : { ...post, readnum: { $gte: 0 } }
    const doc = await this.posts.findOneAndUpdate(filter, READ_COUNT_PIPELINE, {
      returnDocument: 'before',
    })
    return doc === null ? null : toPost(doc)
  }

  /**
   * 지우지 않은 글을 한 번의 원자 갱신으로 지우고 갱신 **뒤** 문서를 돌려준다. 이미 지운 글(readnum < 0)과
   * 없는 글은 아무것도 쓰지 않고 null.
   */
  async deletePost(board: number, number: number): Promise<BoardPost | null> {
    const filter: Filter<BoardPostDoc> = {
      ...this.postFilter(board, number),
      readnum: { $gte: 0 },
    }
    const doc = await this.posts.findOneAndUpdate(filter, DELETE_PIPELINE, {
      returnDocument: 'after',
    })
    return doc === null ? null : toPost(doc)
  }
}
