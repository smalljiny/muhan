import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MongoOperationTimeoutError, type Db } from 'mongodb'
import { createBlockedReplies, measure } from './blockedReplies.testutil.js'
import { BoardRepository, type BoardPostInsert } from './boardRepository.js'
import { HouseRepository } from './houseRepository.js'
import { MailRepository, type MailLetterInsert } from './mailRepository.js'
import { MemoRepository, type MemoInsert } from './memoRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { READ_TIMEOUT_MS } from './readLimit.js'
import { VoteRepository } from './voteRepository.js'

/**
 * 우편·메모·게시판·투표·집 저장소의 읽기 제한. 다섯을 한 파일에서 보아 mongod를 한 번만 띄운다. 방식은
 * `familyRepository.timeout.test.ts`와 같다.
 */

const NOW = new Date(Date.UTC(2026, 11, 24, 0, 0, 0))

/** 막는 시간과 넉넉히 벌려, 정확한 시각이 아니라 어느 쪽이 먼저인지만 본다. */
const LIMIT_MS = 400
const READ_BLOCK_MS = 1_300
const WRITE_BLOCK_MS = 600

/** mongod와 Node의 시계 차이. 막은 시간을 다 기다렸는지 볼 때 뺀다. 빼고도 쓰기의 하한은 읽기 제한보다 길다. */
const CLOCK_SLACK_MS = 50

const READ_COMMANDS = ['find', 'aggregate']
const WRITE_COMMANDS = ['insert', 'update', 'delete', 'findAndModify']

const BOARD = 100
const TO = 'char-to'
const FROM = 'char-from'
/** 고른 편지만 지우는 쓰기의 받는 사람. TO의 편지를 모두 지우는 쓰기와 겹치지 않는다. */
const PICK = 'char-pick'

const COLLECTIONS = [
  'mails',
  'memos',
  'boardPosts',
  'boardCounters',
  'voteAgendas',
  'voteBallots',
  'houseResidents',
  'houseInvites',
]

const letter = (recipientId: string): MailLetterInsert => ({
  recipientId,
  senderId: FROM,
  senderName: '나래',
  sentAt: NOW,
  lines: ['안녕'],
})

const memoInput = (recipientId: string): MemoInsert => ({
  recipientId,
  senderId: FROM,
  senderName: '나래',
  sentAt: NOW,
  text: '안녕',
})

const post = (number: number): BoardPostInsert => ({
  board: BOARD,
  number,
  authorId: FROM,
  authorName: '나래',
  postedAt: NOW,
  title: '제목',
  lines: ['본문'],
})

/** 다섯 저장소 한 벌. 제한을 넘기지 않으면 생성자의 기본값을 쓴다. */
const createRepos = (db: Db, limitMs?: number) => ({
  mail: new MailRepository(db, undefined, limitMs),
  memo: new MemoRepository(db, undefined, limitMs),
  board: new BoardRepository(db, limitMs),
  vote: new VoteRepository(db, () => NOW, limitMs),
  house: new HouseRepository(db, limitMs),
})

type Repos = ReturnType<typeof createRepos>
type Call = readonly [string, (repos: Repos) => Promise<unknown>]

/** 다섯 저장소의 공개 읽기 전부. 하나가 명령을 하나씩 보낸다. */
const READS: readonly Call[] = [
  ['mail.listForRecipient', ({ mail }) => mail.listForRecipient(TO)],
  ['mail.hasLetters', ({ mail }) => mail.hasLetters(TO)],
  ['mail.latestSentAt', ({ mail }) => mail.latestSentAt(TO)],
  ['mail.countForRecipient', ({ mail }) => mail.countForRecipient(TO)],
  ['mail.countFromSender', ({ mail }) => mail.countFromSender(TO, FROM)],
  ['memo.listForRecipient', ({ memo }) => memo.listForRecipient(TO)],
  ['memo.countForRecipient', ({ memo }) => memo.countForRecipient(TO)],
  ['memo.countFromSender', ({ memo }) => memo.countFromSender(TO, FROM)],
  ['board.listPosts', ({ board }) => board.listPosts(BOARD, { includeDeleted: true, limit: 20 })],
  ['board.findPost', ({ board }) => board.findPost(BOARD, 2)],
  ['vote.readAgenda', ({ vote }) => vote.readAgenda()],
  ['vote.readBallot', ({ vote }) => vote.readBallot('char-a')],
  ['vote.listBallots', ({ vote }) => vote.listBallots(1)],
  ['vote.countBallots', ({ vote }) => vote.countBallots()],
  ['house.listResidents', ({ house }) => house.listResidents()],
  ['house.listInvites', ({ house }) => house.listInvites()],
]

/** 안에서 먼저 읽는 `replaceAgenda`·`removeAgenda`를 뺀 쓰기 전부와 그 결과. 서로 다른 문서를 바꾼다. */
const WRITES: readonly (readonly [...Call, unknown])[] = [
  ['mail.insertLetter', ({ mail }) => mail.insertLetter(letter('char-new')), undefined],
  ['mail.deleteAllForRecipient', ({ mail }) => mail.deleteAllForRecipient(TO), undefined],
  ['mail.deleteLetters', ({ mail }) => mail.deleteLetters(PICK, ['mail-1']), undefined],
  ['memo.insertMemo', ({ memo }) => memo.insertMemo(memoInput('char-new')), undefined],
  ['memo.deleteDelivered', ({ memo }) => memo.deleteDelivered(TO, ['memo-1']), undefined],
  ['board.allocateNumber', ({ board }) => board.allocateNumber(BOARD), 2],
  ['board.insertPost', ({ board }) => board.insertPost(post(5)), undefined],
  [
    'board.readAndCount',
    ({ board }) => board.readAndCount(BOARD, 2, { includeDeleted: false }),
    expect.objectContaining({ number: 2, readnum: 0 }),
  ],
  [
    'board.deletePost',
    ({ board }) => board.deletePost(BOARD, 3),
    expect.objectContaining({ number: 3, readnum: -1 }),
  ],
  ['vote.writeBallot', ({ vote }) => vote.writeBallot('char-b', 1, 'B'), undefined],
  [
    'vote.setAgendaOpen',
    ({ vote }) => vote.setAgendaOpen(false),
    { revision: 1, open: false, questions: ['첫째'] },
  ],
  ['house.assignResident', ({ house }) => house.assignResident('char-b', 6, NOW), undefined],
  ['house.releaseResident', ({ house }) => house.releaseResident('char-a'), true],
  ['house.saveInvites(넣기)', ({ house }) => house.saveInvites(6, ['손님'], NOW), undefined],
  ['house.saveInvites(비우기)', ({ house }) => house.saveInvites(5, [], NOW), undefined],
]

describe('우편·메모·게시판·투표·집 저장소의 읽기 제한 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  /** 준비와 확인에 쓴다. 연결을 새로 맺는 시간이 짧은 제한에 들지 않는다. */
  let repos: Repos
  let limited: Repos
  let replies: ReturnType<typeof createBlockedReplies>

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_mailbox_timeout_test', { enableTestCommands: true })
    replies = createBlockedReplies(harness)
    db = harness.db
    repos = createRepos(db)
    limited = createRepos(db, LIMIT_MS)
    await Promise.all([repos.mail.init(), repos.memo.init(), repos.board.init(), repos.vote.init()])
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(COLLECTIONS.map((name) => db.collection(name).deleteMany({})))
    await repos.vote.replaceAgenda(['첫째'])
    await Promise.all([
      repos.mail.insertLetter(letter(TO)),
      new MailRepository(db, () => 'mail-1').insertLetter(letter(PICK)),
      new MemoRepository(db, () => 'memo-1').insertMemo(memoInput(TO)),
      repos.board.insertPost(post(2)),
      repos.board.insertPost(post(3)),
      repos.vote.writeBallot('char-a', 1, 'A'),
      repos.house.assignResident('char-a', 5, NOW),
      repos.house.saveInvites(5, ['손님'], NOW),
    ])
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await replies.unblockReplies()
  })

  describe('응답이 오지 않을 때', () => {
    it('공개 읽기 열여섯이 저마다 제한 시간 뒤 오류로 끝나고 연결을 돌려준다', async () => {
      await replies.warmPool(READS.length)
      await replies.blockReplies(READ_COMMANDS, READ_BLOCK_MS)
      expect(replies.checkedOut).toBe(0)

      const outcomes = await Promise.all(READS.map(([, read]) => measure(() => read(limited))))

      const results = outcomes.map(({ error, elapsedMs }, index) => ({
        read: READS[index]?.[0],
        timedOut: error instanceof MongoOperationTimeoutError,
        beforeReply: elapsedMs < READ_BLOCK_MS,
      }))
      expect(results).toEqual(READS.map(([read]) => ({ read, timedOut: true, beforeReply: true })))
      expect(replies.peakCheckedOut).toBe(READS.length)
      await replies.waitForCheckedOut(0)
    })

    it('replaceAgenda는 둘째 읽기(지운 안건의 revision)만 막혀도 끊기고 안건을 바꾸지 않는다', async () => {
      await replies.warmPool(1)
      const timeout = vi.spyOn(AbortSignal, 'timeout')
      // 첫 find(현재 안건)는 그냥 보내고 그 뒤의 find만 막는다.
      await harness.client.db('admin').command({
        configureFailPoint: 'failCommand',
        mode: { skip: 1 },
        data: { failCommands: ['find'], blockConnection: true, blockTimeMS: READ_BLOCK_MS },
      })

      const { error, elapsedMs } = await measure(() => limited.vote.replaceAgenda(['둘째']))

      expect(error).toBeInstanceOf(MongoOperationTimeoutError)
      expect(elapsedMs).toBeLessThan(READ_BLOCK_MS)
      // 신호가 둘이면 첫 읽기는 끝났고 끊긴 것은 둘째다.
      expect(timeout.mock.calls).toEqual([[LIMIT_MS], [LIMIT_MS]])
      await replies.waitForCheckedOut(0)

      await replies.unblockReplies()
      expect(await repos.vote.readAgenda()).toEqual({
        revision: 1,
        open: true,
        questions: ['첫째'],
      })
    })

    it('removeAgenda는 revision을 읽다가 끊기고 안건과 투표를 지우지 않는다', async () => {
      await replies.warmPool(1)
      await replies.blockReplies(['find'], READ_BLOCK_MS)

      const { error, elapsedMs } = await measure(() => limited.vote.removeAgenda())

      expect(error).toBeInstanceOf(MongoOperationTimeoutError)
      expect(elapsedMs).toBeLessThan(READ_BLOCK_MS)
      await replies.waitForCheckedOut(0)

      await replies.unblockReplies()
      expect((await repos.vote.readAgenda())?.revision).toBe(1)
      expect(await repos.vote.countBallots()).toBe(1)
    })
  })

  it('상한이 없거나 101건을 넘는 목록 셋은 한 번의 응답으로 다 읽는다', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `many-${index}`)
    const houseIds = Array.from({ length: 127 }, (_, index) => index + 1)
    await db
      .collection<{ _id: string }>('voteBallots')
      .insertMany(
        ids.map((_id) => ({ _id, schemaVersion: 1, revision: 2, choices: 'A', castAt: NOW })),
      )
    await db
      .collection<{ _id: string }>('houseResidents')
      .insertMany(ids.map((_id, index) => ({ _id, houseId: (index % 127) + 1, since: NOW })))
    await db.collection('houseInvites').deleteMany({})
    await db
      .collection<{ _id: number }>('houseInvites')
      .insertMany(houseIds.map((_id) => ({ _id, names: ['손님'], updatedAt: NOW })))
    await replies.blockReplies(['getMore'], READ_BLOCK_MS)

    const ballots = await measure(() => limited.vote.listBallots(2))
    const residents = await measure(() => limited.house.listResidents())
    const invites = await measure(() => limited.house.listInvites())

    expect(ballots.value).toHaveLength(ids.length)
    expect(residents.value).toHaveLength(ids.length + 1)
    expect(invites.value).toHaveLength(houseIds.length)
    for (const { elapsedMs } of [ballots, residents, invites]) {
      expect(elapsedMs).toBeLessThan(READ_BLOCK_MS)
    }
  })

  describe('쓰기', () => {
    it('읽기 제한보다 오래 걸려도 끊기지 않고 반영된다', async () => {
      await replies.blockReplies(WRITE_COMMANDS, WRITE_BLOCK_MS)

      const outcomes = await Promise.all(WRITES.map(([, write]) => measure(() => write(limited))))

      const results = outcomes.map(({ error, value, elapsedMs }, index) => ({
        write: WRITES[index]?.[0],
        error,
        value,
        waited: elapsedMs >= WRITE_BLOCK_MS - CLOCK_SLACK_MS,
      }))
      expect(results).toEqual(
        WRITES.map(([write, , value]) => ({ write, error: undefined, value, waited: true })),
      )

      const { mail, memo, board, vote, house } = repos
      expect(await mail.countForRecipient('char-new')).toBe(1)
      expect(await mail.countForRecipient(TO)).toBe(0)
      expect(await mail.countForRecipient(PICK)).toBe(0)
      expect(await memo.countForRecipient('char-new')).toBe(1)
      expect(await memo.countForRecipient(TO)).toBe(0)
      const posts = await board.listPosts(BOARD, { includeDeleted: true, limit: 20 })
      // 조회수와 삭제 표시는 한 번만 바뀐다.
      expect(posts.map(({ number, readnum }) => [number, readnum])).toEqual([
        [5, 0],
        [3, -1],
        [2, 1],
      ])
      expect(await db.collection('boardCounters').find().toArray()).toEqual([
        { _id: BOARD, seq: 1 },
      ])
      expect((await vote.readBallot('char-b'))?.choices).toBe('B')
      expect((await vote.readAgenda())?.open).toBe(false)
      expect(await house.listResidents()).toEqual([
        { characterId: 'char-b', houseId: 6, since: NOW },
      ])
      expect(await house.listInvites()).toEqual([{ houseId: 6, names: ['손님'], updatedAt: NOW }])
    })

    // 둘은 안에서 먼저 읽어 신호를 만들므로, 쓰기 명령이 늦어도 끊기지 않는 것만 본다.
    it('replaceAgenda는 쓰기 명령 셋이 늦어도 끊기지 않고 반영된다', async () => {
      // 안건이 없을 때 등록하면 남은 투표를 먼저 지워 쓰기 명령을 모두 지난다.
      await db.collection('voteAgendas').deleteMany({})
      await replies.blockReplies(WRITE_COMMANDS, WRITE_BLOCK_MS)

      const { error, value, elapsedMs } = await measure(() => limited.vote.replaceAgenda(['둘째']))

      expect(error).toBeUndefined()
      expect(value).toEqual({ revision: 1, removedBallots: 1 })
      expect(elapsedMs).toBeGreaterThanOrEqual(3 * (WRITE_BLOCK_MS - CLOCK_SLACK_MS))
      expect((await repos.vote.readAgenda())?.questions).toEqual(['둘째'])
      expect(await repos.vote.countBallots()).toBe(0)
    })

    it('removeAgenda는 쓰기 명령 셋이 늦어도 끊기지 않고 반영된다', async () => {
      await replies.blockReplies(WRITE_COMMANDS, WRITE_BLOCK_MS)

      const { error, value, elapsedMs } = await measure(() => limited.vote.removeAgenda())

      expect(error).toBeUndefined()
      expect(value).toEqual({ removed: true, removedBallots: 1 })
      expect(elapsedMs).toBeGreaterThanOrEqual(3 * (WRITE_BLOCK_MS - CLOCK_SLACK_MS))
      expect(await repos.vote.readAgenda()).toBeNull()
      expect(await repos.vote.countBallots()).toBe(0)
    })

    it.each(WRITES)('%s는 신호를 만들지 않는다', async (_name, write) => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      await write(limited)

      expect(timeout).not.toHaveBeenCalled()
    })
  })

  describe('제한 신호', () => {
    it.each<Call>([
      ['MailRepository', ({ mail }) => mail.hasLetters(TO)],
      ['MemoRepository', ({ memo }) => memo.listForRecipient(TO)],
      ['BoardRepository', ({ board }) => board.findPost(BOARD, 2)],
      ['VoteRepository', ({ vote }) => vote.readAgenda()],
      ['HouseRepository', ({ house }) => house.listResidents()],
    ])('%s에 제한을 넘기지 않으면 30초다', async (_name, read) => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      await read(createRepos(db))

      expect(READ_TIMEOUT_MS).toBe(30_000)
      expect(timeout.mock.calls).toEqual([[30_000]])
    })

    it.each(READS)('%s는 부를 때마다 신호를 하나만 새로 만든다', async (_name, read) => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      await read(limited)
      expect(timeout.mock.calls).toEqual([[LIMIT_MS]])

      await read(limited)
      expect(timeout).toHaveBeenCalledTimes(2)
    })
  })
})
