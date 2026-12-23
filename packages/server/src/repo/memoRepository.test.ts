import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { Db } from 'mongodb'
import { MemoRepository, type MemoInsert } from './memoRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const BASE_TIME = Date.UTC(2026, 11, 22, 0, 0, 0)

/** 테스트용 유효 메모 입력 팩토리. */
function makeMemo(overrides: Partial<MemoInsert> = {}): MemoInsert {
  return {
    recipientId: 'char-a',
    senderId: 'char-s',
    senderName: '철수',
    sentAt: new Date(BASE_TIME),
    text: '안녕하세요.',
    ...overrides,
  }
}

/** 주어진 순서대로 id를 내주는 newId — 같은 sentAt의 `_id` 정렬을 고정한다. */
function queuedIds(ids: readonly string[]): () => string {
  const queue = [...ids]
  return () => {
    const next = queue.shift()
    if (next === undefined) throw new Error('id 큐가 비었다')
    return next
  }
}

function minutesAfterBase(minutes: number): Date {
  return new Date(BASE_TIME + minutes * 60_000)
}

describe('MemoRepository (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: MemoRepository

  const storedIds = async (): Promise<string[]> => {
    const docs = await db.collection<{ _id: string }>('memos').find().sort({ _id: 1 }).toArray()
    return docs.map((doc) => doc._id)
  }

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_memo_repo_test')
    db = harness.db
    repo = new MemoRepository(db)
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('memos').deleteMany({})
  })

  describe('init', () => {
    it('다시 호출해도 성공하고 { recipientId, sentAt, _id } 인덱스가 정확히 하나다', async () => {
      await repo.init()

      const indexes = (await db.collection('memos').listIndexes().toArray()) as Array<{
        key: Record<string, number>
      }>
      const matching = indexes.filter(
        (index) =>
          JSON.stringify(index.key) === JSON.stringify({ recipientId: 1, sentAt: 1, _id: 1 }),
      )
      expect(matching).toHaveLength(1)
    })
  })

  describe('insertMemo', () => {
    it('Promise가 풀린 직후 문서가 컬렉션에 있다(SaveEngine 없이 즉시 쓰기)', async () => {
      await repo.insertMemo(makeMemo())

      const raw = await db.collection('memos').findOne({ recipientId: 'char-a' })
      expect(raw).toEqual({
        ...makeMemo(),
        _id: expect.stringMatching(/^[0-9a-f]{24}$/) as string,
        schemaVersion: 1,
      })
    })

    const rejected: ReadonlyArray<{ name: string; memo: MemoInsert }> = [
      { name: 'ASCII 81바이트 본문', memo: makeMemo({ text: 'a'.repeat(81) }) },
      { name: 'a + 한글 40자(81바이트) 본문', memo: makeMemo({ text: `a${'가'.repeat(40)}` }) },
      { name: '빈 본문', memo: makeMemo({ text: '' }) },
      { name: '41자 senderName', memo: makeMemo({ senderName: '가'.repeat(41) }) },
      { name: '빈 senderName', memo: makeMemo({ senderName: '' }) },
      { name: '빈 recipientId', memo: makeMemo({ recipientId: '' }) },
      { name: '빈 senderId', memo: makeMemo({ senderId: '' }) },
      { name: '여분 키', memo: { ...makeMemo(), extra: 1 } as unknown as MemoInsert },
    ]

    it.each(rejected)('$name은 throw하고 아무것도 쓰지 않는다', async ({ memo }) => {
      await expect(repo.insertMemo(memo)).rejects.toThrow()
      expect(await storedIds()).toEqual([])
    })

    // #338: 저장 스키마는 와이어 금지 문자를 보지 않고 구조·길이만 본다.
    const accepted: ReadonlyArray<{ name: string; memo: MemoInsert }> = [
      { name: 'ASCII 80바이트 본문', memo: makeMemo({ text: 'a'.repeat(80) }) },
      { name: '한글 40자(80바이트) 본문', memo: makeMemo({ text: '가'.repeat(40) }) },
      { name: '금지 문자가 든 본문', memo: makeMemo({ text: '종\u0007소리' }) },
      { name: '40자 senderName', memo: makeMemo({ senderName: '가'.repeat(40) }) },
      { name: '금지 문자가 든 senderName', memo: makeMemo({ senderName: '철\u0007수' }) },
    ]

    it.each(accepted)('$name은 저장되고 그대로 읽힌다', async ({ memo }) => {
      await repo.insertMemo(memo)

      const [stored] = await repo.listForRecipient(memo.recipientId)
      expect(stored?.text).toBe(memo.text)
      expect(stored?.senderName).toBe(memo.senderName)
    })
  })

  describe('listForRecipient', () => {
    it('그 받는 사람의 메모만 sentAt·_id 오름차순으로 돌려준다', async () => {
      // init하지 않은 DB를 쓴다 — 인덱스가 있으면 정렬을 빠뜨려도 인덱스 순서로 읽혀 가려진다.
      const ordered = new MemoRepository(
        harness.client.db('muhan_memo_repo_unindexed_test'),
        queuedIds(['m-3', 'm-b', 'm-2', 'm-1']),
      )
      await ordered.insertMemo(makeMemo({ sentAt: minutesAfterBase(5), text: '셋' }))
      await ordered.insertMemo(makeMemo({ recipientId: 'char-b' }))
      // 같은 sentAt 두 건 — 늦게 넣은 m-1이 _id 순으로 앞선다.
      await ordered.insertMemo(makeMemo({ sentAt: minutesAfterBase(1), text: '둘' }))
      await ordered.insertMemo(makeMemo({ sentAt: minutesAfterBase(1), text: '하나' }))

      const common = { senderId: 'char-s', senderName: '철수' }
      expect(await ordered.listForRecipient('char-a')).toEqual([
        { ...common, _id: 'm-1', sentAt: minutesAfterBase(1), text: '하나' },
        { ...common, _id: 'm-2', sentAt: minutesAfterBase(1), text: '둘' },
        { ...common, _id: 'm-3', sentAt: minutesAfterBase(5), text: '셋' },
      ])
    })

    it('45건 중 가장 오래된 40건만 읽는다', async () => {
      // 새 메모부터 넣어 삽입 순서가 아니라 sentAt 순으로 자르는지 본다.
      for (let i = 44; i >= 0; i--) {
        await repo.insertMemo(makeMemo({ sentAt: minutesAfterBase(i), text: `${i}` }))
      }

      const memos = await repo.listForRecipient('char-a')

      expect(memos.map((memo) => memo.text)).toEqual(Array.from({ length: 40 }, (_, i) => `${i}`))
    })

    it('메모가 없으면 빈 배열이다', async () => {
      expect(await repo.listForRecipient('nobody')).toEqual([])
    })

    it('스키마를 벗어난 저장 문서는 읽을 때 throw한다', async () => {
      await db
        .collection<{ _id: string }>('memos')
        .insertOne({ _id: 'bad', schemaVersion: 2, ...makeMemo() } as { _id: string })

      await expect(repo.listForRecipient('char-a')).rejects.toThrow()
    })
  })

  describe('countForRecipient', () => {
    it('그 받는 사람의 메모만 센다', async () => {
      expect(await repo.countForRecipient('char-a')).toBe(0)
      for (let i = 0; i < 3; i++) await repo.insertMemo(makeMemo())
      await repo.insertMemo(makeMemo({ recipientId: 'char-b' }))

      expect(await repo.countForRecipient('char-a')).toBe(3)
    })
  })

  describe('countFromSender', () => {
    it('받는 사람과 보낸이가 모두 맞는 메모만 센다', async () => {
      expect(await repo.countFromSender('char-a', 'char-s')).toBe(0)
      for (let i = 0; i < 3; i++) await repo.insertMemo(makeMemo())
      // 같은 보낸이가 다른 사람에게, 다른 보낸이가 같은 사람에게, 두 id를 맞바꾼 메모
      await repo.insertMemo(makeMemo({ recipientId: 'char-b' }))
      await repo.insertMemo(makeMemo({ senderId: 'char-t' }))
      await repo.insertMemo(makeMemo({ recipientId: 'char-s', senderId: 'char-a' }))

      expect(await repo.countFromSender('char-a', 'char-s')).toBe(3)
      expect(await repo.countFromSender('char-b', 'char-s')).toBe(1)
      expect(await repo.countFromSender('char-a', 'char-t')).toBe(1)
    })

    const invalidIds: ReadonlyArray<{ name: string; value: unknown }> = [
      { name: "{ $ne: '' } 객체", value: { $ne: '' } },
      { name: '빈 문자열', value: '' },
      { name: 'undefined', value: undefined },
    ]

    it.each(invalidIds)('두 id 각각 $name이면 throw한다', async ({ value }) => {
      const id = value as string
      await expect(repo.countFromSender(id, 'char-s')).rejects.toThrow()
      await expect(repo.countFromSender('char-a', id)).rejects.toThrow()
    })
  })

  describe('deleteDelivered', () => {
    beforeEach(async () => {
      const seeded = new MemoRepository(db, queuedIds(['a-1', 'a-2', 'a-3', 'b-1']))
      for (let i = 0; i < 3; i++) await seeded.insertMemo(makeMemo())
      await seeded.insertMemo(makeMemo({ recipientId: 'char-b' }))
    })

    it('목록의 _id만 지우고 나머지는 남긴다', async () => {
      await repo.deleteDelivered('char-a', ['a-1', 'a-3'])
      expect(await storedIds()).toEqual(['a-2', 'b-1'])
    })

    it('다른 받는 사람 앞 문서는 _id가 목록에 있어도 남는다', async () => {
      await repo.deleteDelivered('char-a', ['a-1', 'b-1'])
      expect(await storedIds()).toEqual(['a-2', 'a-3', 'b-1'])
    })

    it('ids 40개는 받는다', async () => {
      const ids = ['a-1', ...Array.from({ length: 39 }, (_, i) => `none-${i}`)]
      await repo.deleteDelivered('char-a', ids)
      expect(await storedIds()).toEqual(['a-2', 'a-3', 'b-1'])
    })

    const invalidIds: ReadonlyArray<{ name: string; ids: unknown }> = [
      { name: '빈 배열', ids: [] },
      { name: '41개', ids: ['a-1', ...Array.from({ length: 40 }, (_, i) => `none-${i}`)] },
      { name: '빈 문자열 원소', ids: ['a-1', ''] },
      { name: '객체 원소', ids: ['a-1', { $ne: '' }] },
    ]

    it.each(invalidIds)('ids가 $name이면 throw하고 지우지 않는다', async ({ ids }) => {
      await expect(repo.deleteDelivered('char-a', ids as string[])).rejects.toThrow()
      expect(await storedIds()).toEqual(['a-1', 'a-2', 'a-3', 'b-1'])
    })
  })

  describe('recipientId 검증 — 문자열이 아니거나 비면 필터로 가지 않는다', () => {
    const invalidRecipients: ReadonlyArray<{ name: string; value: unknown }> = [
      { name: "{ $ne: '' } 객체", value: { $ne: '' } },
      { name: '빈 문자열', value: '' },
    ]

    it.each(invalidRecipients)('$name은 throw하고 컬렉션이 그대로다', async ({ value }) => {
      const seeded = new MemoRepository(db, queuedIds(['a-1', 'b-1']))
      await seeded.insertMemo(makeMemo())
      await seeded.insertMemo(makeMemo({ recipientId: 'char-b' }))
      const recipientId = value as string

      await expect(repo.countForRecipient(recipientId)).rejects.toThrow()
      await expect(repo.listForRecipient(recipientId)).rejects.toThrow()
      await expect(repo.deleteDelivered(recipientId, ['a-1', 'b-1'])).rejects.toThrow()
      expect(await storedIds()).toEqual(['a-1', 'b-1'])
    })
  })
})
