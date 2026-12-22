import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { Collection, type Db } from 'mongodb'
import { MailRepository } from './mailRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const BASE_TIME = Date.UTC(2026, 11, 21, 0, 0, 0)

describe('MailRepository.latestSentAt (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: MailRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_mail_latest_test')
    db = harness.db
    repo = new MailRepository(db)
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('mails').deleteMany({})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function send(recipientId: string, offsetMs: number): Promise<void> {
    await repo.insertLetter({
      recipientId,
      senderId: 'char-s',
      senderName: '철수',
      sentAt: new Date(BASE_TIME + offsetMs),
      lines: ['안녕하세요.'],
    })
  }

  it('빈 우편함은 null이다', async () => {
    expect(await repo.latestSentAt('char-a')).toBeNull()
  })

  it('넣은 순서와 무관하게 가장 큰 sentAt을 epoch ms로 돌려준다', async () => {
    await send('char-a', 1_000)
    await send('char-a', 3_001)
    await send('char-a', 2_000)

    expect(await repo.latestSentAt('char-a')).toBe(BASE_TIME + 3_001)
  })

  it('같은 sentAt 두 통이면 그 시각을 돌려준다', async () => {
    await send('char-a', 5_000)
    await send('char-a', 5_000)

    expect(await repo.latestSentAt('char-a')).toBe(BASE_TIME + 5_000)
  })

  it('다른 받는 사람의 더 최근 편지는 보지 않는다', async () => {
    await send('char-a', 1_000)
    await send('char-b', 9_000)

    expect(await repo.latestSentAt('char-a')).toBe(BASE_TIME + 1_000)
  })

  it.each([
    ['빈 문자열', ''],
    ['연산자 객체', { $ne: '' }],
  ])('recipientId가 %s이면 reject한다', async (_label, recipientId) => {
    await expect(repo.latestSentAt(recipientId as string)).rejects.toThrow()
  })

  it('sentAt·_id 내림차순 조회가 기존 인덱스를 역방향으로 스캔한다', async () => {
    await send('char-a', 1_000)
    await send('char-a', 2_000)
    // 저장소가 실제로 보낸 필터·옵션을 잡아 그대로 explain한다(동작은 원본에 위임).
    const findOne = vi.spyOn(Collection.prototype, 'findOne')

    await repo.latestSentAt('char-a')

    expect(findOne).toHaveBeenCalledTimes(1)
    const [filter, options] = findOne.mock.calls[0] ?? []
    // 같은 sentAt이면 _id 큰 쪽 — 돌려주는 시각이 같아 결과로는 구분되지 않으므로 정렬 키로 고정한다.
    expect(options?.sort).toEqual({ sentAt: -1, _id: -1 })
    const explained = (await db
      .collection('mails')
      .find(filter ?? {}, options)
      .limit(1)
      .explain('queryPlanner')) as { queryPlanner: { winningPlan: unknown } }
    const plan = JSON.stringify(explained.queryPlanner.winningPlan)
    expect(plan).toContain('"stage":"IXSCAN"')
    expect(plan).toContain('"keyPattern":{"recipientId":1,"sentAt":1,"_id":1}')
    expect(plan).toContain('"direction":"backward"')
    expect(plan).not.toContain('"stage":"SORT"')
    expect(plan).not.toContain('"stage":"COLLSCAN"')
  })
})
