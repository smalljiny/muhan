import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { Db } from 'mongodb'
import { ZodError } from 'zod'
import { MailRepository, type MailLetterInsert } from './mailRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const BASE_TIME = Date.UTC(2026, 11, 21, 0, 0, 0)

/** 테스트용 유효 편지 입력 팩토리. */
function makeLetter(overrides: Partial<MailLetterInsert> = {}): MailLetterInsert {
  return {
    recipientId: 'char-a',
    senderId: 'char-s',
    senderName: '철수',
    sentAt: new Date(BASE_TIME),
    lines: ['안녕하세요.'],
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

describe('MailRepository (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let repo: MailRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_mail_repo_test')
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

  describe('init', () => {
    it('두 번 호출해도 성공하고 { recipientId, sentAt, _id } 인덱스가 정확히 하나다', async () => {
      await repo.init()
      await repo.init()

      const indexes = (await db.collection('mails').listIndexes().toArray()) as Array<{
        key: Record<string, number>
      }>
      const matching = indexes.filter(
        (index) =>
          JSON.stringify(index.key) === JSON.stringify({ recipientId: 1, sentAt: 1, _id: 1 }),
      )
      expect(matching).toHaveLength(1)
    })
  })

  describe('insertLetter', () => {
    it('Promise가 풀린 직후 문서가 컬렉션에 있다(SaveEngine 없이 즉시 쓰기)', async () => {
      await repo.insertLetter(makeLetter({ recipientId: 'char-now' }))

      const raw = await db.collection('mails').findOne({ recipientId: 'char-now' })
      expect(raw).not.toBeNull()
      expect(raw?.schemaVersion).toBe(1)
      expect(typeof raw?._id).toBe('string')
      expect((raw?._id as unknown as string).length).toBeGreaterThan(0)
    })

    it('주입한 newId를 문서 _id로 쓴다', async () => {
      const custom = new MailRepository(db, queuedIds(['mail-fixed']))
      await custom.insertLetter(makeLetter())

      const raw = await db.collection<{ _id: string }>('mails').findOne({ _id: 'mail-fixed' })
      expect(raw).not.toBeNull()
    })
  })

  describe('listForRecipient', () => {
    it('받는 사람의 편지만 sentAt·_id 오름차순으로 돌려준다', async () => {
      const ordered = new MailRepository(db, queuedIds(['m-3', 'm-b1', 'm-2', 'm-1', 'm-b2']))
      await ordered.insertLetter(
        makeLetter({ recipientId: 'a', sentAt: minutesAfterBase(5), lines: ['셋'] }),
      )
      await ordered.insertLetter(makeLetter({ recipientId: 'b', sentAt: minutesAfterBase(0) }))
      // 같은 sentAt 두 통 — 늦게 넣은 m-1이 _id 순으로 앞선다.
      await ordered.insertLetter(
        makeLetter({ recipientId: 'a', sentAt: minutesAfterBase(1), lines: ['둘'] }),
      )
      await ordered.insertLetter(
        makeLetter({ recipientId: 'a', sentAt: minutesAfterBase(1), lines: ['하나'] }),
      )
      await ordered.insertLetter(makeLetter({ recipientId: 'b', sentAt: minutesAfterBase(2) }))

      const letters = await repo.listForRecipient('a')

      expect(letters.map((letter) => letter._id)).toEqual(['m-1', 'm-2', 'm-3'])
      expect(letters.map((letter) => letter.lines)).toEqual([['하나'], ['둘'], ['셋']])
    })

    it('결과 편지는 { _id, senderId, senderName, sentAt: Date, lines }만 담는다', async () => {
      const custom = new MailRepository(db, queuedIds(['m-shape']))
      await custom.insertLetter(
        makeLetter({ senderId: 'char-x', senderName: '영희', lines: ['', '  들여쓰기'] }),
      )

      const [letter] = await repo.listForRecipient('char-a')

      expect(letter).toEqual({
        _id: 'm-shape',
        senderId: 'char-x',
        senderName: '영희',
        sentAt: new Date(BASE_TIME),
        lines: ['', '  들여쓰기'],
      })
      expect(letter?.sentAt).toBeInstanceOf(Date)
    })

    it('읽기 한도 — 40통 저장 시 40통을 모두 돌려준다', async () => {
      for (let i = 0; i < 40; i++) {
        await repo.insertLetter(makeLetter({ sentAt: minutesAfterBase(i) }))
      }

      const letters = await repo.listForRecipient('char-a')
      expect(letters).toHaveLength(40)
    })

    it('읽기 한도 — 41통 저장 시 가장 오래된 40통을 돌려준다', async () => {
      // 가장 새 편지를 먼저 넣어 삽입 순서가 아니라 sentAt 순으로 자르는지 본다.
      await repo.insertLetter(makeLetter({ sentAt: minutesAfterBase(40), lines: ['가장 새 편지'] }))
      for (let i = 0; i < 40; i++) {
        await repo.insertLetter(makeLetter({ sentAt: minutesAfterBase(i), lines: [`${i}`] }))
      }

      const letters = await repo.listForRecipient('char-a')

      expect(letters).toHaveLength(40)
      expect(letters[0]?.lines).toEqual(['0'])
      expect(letters[39]?.lines).toEqual(['39'])
      expect(letters.some((letter) => letter.lines[0] === '가장 새 편지')).toBe(false)
    })

    it('편지가 없으면 빈 배열이다', async () => {
      expect(await repo.listForRecipient('nobody')).toEqual([])
    })
  })

  describe('hasLetters', () => {
    it('0통이면 false, 1통이면 true다', async () => {
      expect(await repo.hasLetters('char-a')).toBe(false)
      await repo.insertLetter(makeLetter())
      expect(await repo.hasLetters('char-a')).toBe(true)
      expect(await repo.hasLetters('char-b')).toBe(false)
    })
  })

  describe('countForRecipient', () => {
    it('0·3·20통을 센다', async () => {
      expect(await repo.countForRecipient('char-a')).toBe(0)
      for (let i = 0; i < 3; i++)
        await repo.insertLetter(makeLetter({ sentAt: minutesAfterBase(i) }))
      expect(await repo.countForRecipient('char-a')).toBe(3)
      for (let i = 3; i < 20; i++)
        await repo.insertLetter(makeLetter({ sentAt: minutesAfterBase(i) }))
      await repo.insertLetter(makeLetter({ recipientId: 'char-b' }))
      expect(await repo.countForRecipient('char-a')).toBe(20)
    })
  })

  describe('countFromSender', () => {
    it('받는 사람과 보낸이가 모두 맞는 편지만 센다', async () => {
      expect(await repo.countFromSender('char-a', 'char-s')).toBe(0)
      for (let i = 0; i < 3; i++) await repo.insertLetter(makeLetter())
      // 같은 보낸이가 다른 사람에게, 다른 보낸이가 같은 사람에게, 두 id를 맞바꾼 편지
      await repo.insertLetter(makeLetter({ recipientId: 'char-b' }))
      await repo.insertLetter(makeLetter({ senderId: 'char-t' }))
      await repo.insertLetter(makeLetter({ recipientId: 'char-s', senderId: 'char-a' }))

      expect(await repo.countFromSender('char-a', 'char-s')).toBe(3)
      expect(await repo.countFromSender('char-b', 'char-s')).toBe(1)
      expect(await repo.countFromSender('char-a', 'char-t')).toBe(1)
    })

    const invalidIds: ReadonlyArray<{ name: string; value: unknown }> = [
      { name: "{ $ne: '' } 객체", value: { $ne: '' } },
      { name: '빈 문자열', value: '' },
      { name: 'undefined', value: undefined },
    ]

    it.each(invalidIds)('두 id 각각 $name이면 reject된다', async ({ value }) => {
      const id = value as string
      await expect(repo.countFromSender(id, 'char-s')).rejects.toThrow(ZodError)
      await expect(repo.countFromSender('char-a', id)).rejects.toThrow(ZodError)
    })
  })

  describe('deleteAllForRecipient', () => {
    it('받는 사람 a의 편지만 지우고 b는 남긴다', async () => {
      await repo.insertLetter(makeLetter({ recipientId: 'a' }))
      await repo.insertLetter(makeLetter({ recipientId: 'a', sentAt: minutesAfterBase(1) }))
      await repo.insertLetter(makeLetter({ recipientId: 'b' }))

      await repo.deleteAllForRecipient('a')

      expect(await repo.countForRecipient('a')).toBe(0)
      expect(await repo.countForRecipient('b')).toBe(1)
    })

    it('0통에서도 throw하지 않는다', async () => {
      await expect(repo.deleteAllForRecipient('nobody')).resolves.toBeUndefined()
    })
  })

  describe('deleteLetters', () => {
    /** a에게 온 세 통(a-1~a-3)과 b에게 온 한 통(b-1)을 넣는다. */
    beforeEach(async () => {
      const seeded = new MailRepository(db, queuedIds(['a-1', 'a-2', 'a-3', 'b-1']))
      for (const [i, recipientId] of ['a', 'a', 'a', 'b'].entries()) {
        await seeded.insertLetter(makeLetter({ recipientId, sentAt: minutesAfterBase(i) }))
      }
    })

    /** 남은 편지의 id 전부. */
    async function remaining(): Promise<string[]> {
      const docs = await db.collection<{ _id: string }>('mails').find().sort({ _id: 1 }).toArray()
      return docs.map((doc) => doc._id)
    }

    it('그 id의 편지만 지우고 나머지는 남긴다', async () => {
      await expect(repo.deleteLetters('a', ['a-1', 'a-3'])).resolves.toBeUndefined()
      expect(await remaining()).toEqual(['a-2', 'b-1'])
    })

    it('남이 받은 편지의 id와 없는 id는 오류 없이 지나가고 남의 편지가 남는다', async () => {
      await expect(repo.deleteLetters('a', ['b-1', '없는-id'])).resolves.toBeUndefined()
      expect(await remaining()).toEqual(['a-1', 'a-2', 'a-3', 'b-1'])

      await repo.deleteLetters('a', ['b-1', 'a-2'])
      expect(await remaining()).toEqual(['a-1', 'a-3', 'b-1'])
    })

    it('중복 id와 40개를 받는다', async () => {
      await repo.deleteLetters('a', ['a-1', 'a-1'])
      await repo.deleteLetters('a', ['a-2', ...Array.from({ length: 39 }, (_, i) => `x-${i}`)])
      expect(await remaining()).toEqual(['a-3', 'b-1'])
    })

    const invalidLetterIds: ReadonlyArray<{ name: string; value: unknown }> = [
      { name: '빈 배열', value: [] },
      { name: '41개', value: ['a-1', ...Array.from({ length: 40 }, (_, i) => `x-${i}`)] },
      { name: '빈 문자열', value: ['a-1', ''] },
      { name: '{ $ne: null } 원소', value: ['a-1', { $ne: null }] },
      { name: '숫자 원소', value: ['a-1', 1] },
      { name: '정규식 원소', value: [/a/] },
      { name: '배열 대신 { $ne: null }', value: { $ne: null } },
      { name: 'null', value: null },
      { name: 'undefined', value: undefined },
    ]

    it.each(invalidLetterIds)('letterIds가 $name이면 reject되고 편지가 모두 남는다', async (c) => {
      await expect(repo.deleteLetters('a', c.value as string[])).rejects.toThrow(ZodError)
      expect(await remaining()).toEqual(['a-1', 'a-2', 'a-3', 'b-1'])
    })

    it.each([
      { name: '{ $ne: null }', value: { $ne: null } },
      { name: '빈 문자열', value: '' },
    ])('recipientId가 $name이면 reject되고 편지가 모두 남는다', async ({ value }) => {
      await expect(repo.deleteLetters(value as string, ['a-1'])).rejects.toThrow(ZodError)
      expect(await remaining()).toEqual(['a-1', 'a-2', 'a-3', 'b-1'])
    })
  })

  describe('스키마 위반 거부 — 삽입 전 throw, 컬렉션 0건', () => {
    const rejected: ReadonlyArray<{ name: string; letter: MailLetterInsert }> = [
      { name: 'lines: []', letter: makeLetter({ lines: [] }) },
      { name: '41줄', letter: makeLetter({ lines: Array.from({ length: 41 }, () => '줄') }) },
      { name: 'ASCII 80바이트 줄', letter: makeLetter({ lines: ['a'.repeat(80)] }) },
      { name: '한글 40자(80바이트) 줄', letter: makeLetter({ lines: ['가'.repeat(40)] }) },
      { name: "senderName: ''", letter: makeLetter({ senderName: '' }) },
      { name: "recipientId: ''", letter: makeLetter({ recipientId: '' }) },
      {
        name: '모르는 키',
        letter: { ...makeLetter(), extra: 1 } as unknown as MailLetterInsert,
      },
    ]

    it.each(rejected)('$name', async ({ letter }) => {
      await expect(repo.insertLetter(letter)).rejects.toThrow()
      expect(await db.collection('mails').countDocuments({})).toBe(0)
    })
  })

  describe('경계 통과 — 40줄·79바이트', () => {
    const accepted: ReadonlyArray<{ name: string; letter: MailLetterInsert }> = [
      { name: '40줄', letter: makeLetter({ lines: Array.from({ length: 40 }, () => '줄') }) },
      { name: 'ASCII 79바이트 줄', letter: makeLetter({ lines: ['a'.repeat(79)] }) },
      { name: '한글 39자(78바이트) 줄', letter: makeLetter({ lines: ['가'.repeat(39)] }) },
      {
        name: 'a + 한글 39자(79바이트) 줄',
        letter: makeLetter({ lines: [`a${'가'.repeat(39)}`] }),
      },
    ]

    it.each(accepted)('$name', async ({ letter }) => {
      await repo.insertLetter(letter)
      expect(await db.collection('mails').countDocuments({})).toBe(1)
    })
  })

  // #338: 저장 스키마는 와이어 위생 규칙(금지 문자)을 쓰지 않고 구조·길이만 본다.
  // 정규화는 송출 단계가 맡으므로 금지 문자가 든 줄·이름도 저장되고 다시 읽힌다.
  describe('저장 허용 — 금지 문자는 구조·길이만 검증(#338)', () => {
    const allowed: ReadonlyArray<{ name: string; letter: MailLetterInsert }> = [
      { name: '줄에 \\u0007', letter: makeLetter({ lines: ['종\u0007소리'] }) },
      { name: 'senderName에 이름 금지 문자', letter: makeLetter({ senderName: '철\u0007수' }) },
      { name: 'senderName에 공백', letter: makeLetter({ senderName: '철 수' }) },
    ]

    it.each(allowed)('$name', async ({ letter }) => {
      await repo.insertLetter(letter)

      const [stored] = await repo.listForRecipient(letter.recipientId)
      expect(stored?.lines).toEqual(letter.lines)
      expect(stored?.senderName).toBe(letter.senderName)
    })

    it('senderName 40자는 저장하고 41자(캐릭터 이름 상한 초과)는 거부한다', async () => {
      await repo.insertLetter(makeLetter({ recipientId: 'name-40', senderName: '가'.repeat(40) }))
      expect(await repo.countForRecipient('name-40')).toBe(1)
      await db.collection('mails').deleteMany({})

      await expect(repo.insertLetter(makeLetter({ senderName: '가'.repeat(41) }))).rejects.toThrow()
      expect(await db.collection('mails').countDocuments({})).toBe(0)
    })
  })

  describe('operator 주입 없음 — 객체 recipientId는 필터로 가지 않는다', () => {
    beforeEach(async () => {
      await repo.insertLetter(makeLetter({ recipientId: 'a' }))
      await repo.insertLetter(makeLetter({ recipientId: 'b' }))
    })

    it('listForRecipient({ $ne: null })는 reject된다', async () => {
      await expect(repo.listForRecipient({ $ne: null } as unknown as string)).rejects.toThrow()
    })

    it("hasLetters({ $gt: '' })는 reject된다", async () => {
      await expect(repo.hasLetters({ $gt: '' } as unknown as string)).rejects.toThrow()
    })

    it('countForRecipient({ $exists: true })는 reject된다', async () => {
      await expect(repo.countForRecipient({ $exists: true } as unknown as string)).rejects.toThrow()
    })

    it('deleteAllForRecipient({ $ne: null })는 reject되고 두 받는 사람의 편지가 남는다', async () => {
      await expect(repo.deleteAllForRecipient({ $ne: null } as unknown as string)).rejects.toThrow()
      expect(await repo.countForRecipient('a')).toBe(1)
      expect(await repo.countForRecipient('b')).toBe(1)
    })

    it("빈 recipientId('')도 reject된다", async () => {
      await expect(repo.listForRecipient('')).rejects.toThrow()
    })
  })
})
