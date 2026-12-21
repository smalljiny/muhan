import { describe, it, expect } from 'vitest'
import { mailLettersEventSchema, serverEventSchema } from 'shared'
import type { MailLetterInput, MailStore, StoredLetter } from './mailStore.js'
import { composeMail, deleteMail, readMail, sendMail } from './mailService.js'

/**
 * 우편 흐름(③받는 사람 ④우편함 ⑤저장) — 가짜 MailStore(메모리 배열, 호출 기록)로 고정한다.
 * 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/post.c | sed -n '28,194p'`.
 */

interface Character {
  readonly _id: string
  readonly name: string
}

interface FakeStore extends MailStore {
  readonly calls: { method: string; args: unknown[] }[]
  readonly letters: (MailLetterInput & { _id: string })[]
  count(method: string): number
}

function fakeStore(
  characters: Character[] = [],
  seed: (MailLetterInput & { _id: string })[] = [],
): FakeStore {
  const calls: { method: string; args: unknown[] }[] = []
  const letters = [...seed]
  const record = (method: string, args: unknown[]): void => {
    calls.push({ method, args })
  }
  const forRecipient = (recipientId: string): (MailLetterInput & { _id: string })[] =>
    letters.filter((letter) => letter.recipientId === recipientId)
  return {
    calls,
    letters,
    count: (method) => calls.filter((call) => call.method === method).length,
    findActiveByName: (name) => {
      record('findActiveByName', [name])
      const lower = name.toLowerCase()
      const hit = characters.find((c) => c.name.toLowerCase() === lower)
      return Promise.resolve(hit === undefined ? null : { _id: hit._id, name: hit.name })
    },
    insertLetter: (letter) => {
      record('insertLetter', [letter])
      letters.push({ ...letter, _id: `m${letters.length + 1}` })
      return Promise.resolve()
    },
    listForRecipient: (recipientId) => {
      record('listForRecipient', [recipientId])
      const list: StoredLetter[] = forRecipient(recipientId).map((l) => ({
        _id: l._id,
        senderId: l.senderId,
        senderName: l.senderName,
        sentAt: l.sentAt,
        lines: l.lines,
      }))
      return Promise.resolve(list)
    },
    hasLetters: (recipientId) => {
      record('hasLetters', [recipientId])
      return Promise.resolve(forRecipient(recipientId).length > 0)
    },
    countForRecipient: (recipientId) => {
      record('countForRecipient', [recipientId])
      return Promise.resolve(forRecipient(recipientId).length)
    },
    deleteAllForRecipient: (recipientId) => {
      record('deleteAllForRecipient', [recipientId])
      for (let i = letters.length - 1; i >= 0; i -= 1) {
        if (letters[i]?.recipientId === recipientId) letters.splice(i, 1)
      }
      return Promise.resolve()
    },
  }
}

const KIM: Character = { _id: 'c-kim', name: 'Kim' }
const ACTOR = { id: 'c-me', name: '철수' }
const NOW = new Date('2026-12-21T05:00:00.000Z')

function lettersFor(recipientId: string, n: number): (MailLetterInput & { _id: string })[] {
  return Array.from({ length: n }, (_, i) => ({
    _id: `seed${i}`,
    recipientId,
    senderId: 'c-other',
    senderName: '영희',
    sentAt: new Date(NOW.getTime() - (n - i) * 1000),
    lines: [`${i}`],
  }))
}

describe('composeMail — 보내기 시작(③받는 사람)', () => {
  it.each([{ line: 'post.c:54', recipient: '없는이름', message: '그런 사용자는 없습니다.' }])(
    '$line 없는 이름 → 거부(조회 1회)',
    async ({ recipient, message }) => {
      const store = fakeStore([KIM])
      expect(await composeMail(store, recipient)).toEqual({ ok: false, message })
      expect(store.count('findActiveByName')).toBe(1)
    },
  )

  it('있는 이름 kim → 서버가 찾은 저장 이름 Kim으로 mail:composing', async () => {
    const store = fakeStore([KIM])
    expect(await composeMail(store, 'kim')).toEqual({
      ok: true,
      event: { type: 'mail:composing', recipient: 'Kim' },
    })
  })

  it('자기 자신 이름도 통과한다', async () => {
    const store = fakeStore([KIM, { _id: ACTOR.id, name: ACTOR.name }])
    expect(await composeMail(store, ACTOR.name)).toEqual({
      ok: true,
      event: { type: 'mail:composing', recipient: '철수' },
    })
  })
})

describe('sendMail — 보내기 확정(③받는 사람 ④우편함 ⑤저장)', () => {
  it.each([{ line: 'post.c:54', message: '그런 사용자는 없습니다.' }])(
    '$line 없는 이름 → 거부·저장 0회',
    async ({ message }) => {
      const store = fakeStore([KIM])
      const result = await sendMail(store, ACTOR, { recipient: '없는이름', lines: ['안녕'] }, NOW)
      expect(result).toEqual({ ok: false, message })
      expect(store.count('countForRecipient')).toBe(0)
      expect(store.count('insertLetter')).toBe(0)
    },
  )

  it.each([{ line: 'post.c:93', message: '편지를 보냈습니다.' }])(
    '$line 내용 없는 편지(lines: []) → mail:sent·개수 조회와 저장 0회',
    async () => {
      const store = fakeStore([KIM])
      const result = await sendMail(store, ACTOR, { recipient: 'kim', lines: [] }, NOW)
      expect(result).toEqual({ ok: true, event: { type: 'mail:sent' } })
      expect(store.count('countForRecipient')).toBe(0)
      expect(store.count('insertLetter')).toBe(0)
    },
  )

  it('우편함 19통 → 저장 1회·mail:sent', async () => {
    const store = fakeStore([KIM], lettersFor(KIM._id, 19))
    const result = await sendMail(store, ACTOR, { recipient: 'kim', lines: ['안녕'] }, NOW)
    expect(result).toEqual({ ok: true, event: { type: 'mail:sent' } })
    expect(store.count('insertLetter')).toBe(1)
    expect(store.letters.filter((l) => l.recipientId === KIM._id)).toHaveLength(20)
  })

  it('우편함 20통 → "그 사람의 우편함이 가득 찼습니다."·저장 0회', async () => {
    const store = fakeStore([KIM], lettersFor(KIM._id, 20))
    const result = await sendMail(store, ACTOR, { recipient: 'kim', lines: ['안녕'] }, NOW)
    expect(result).toEqual({ ok: false, message: '그 사람의 우편함이 가득 찼습니다.' })
    expect(store.count('insertLetter')).toBe(0)
  })

  it('저장 인자는 찾은 _id·행위자 id·이름·now·lines다', async () => {
    const store = fakeStore([KIM])
    const lines = ['  들여쓴 줄', '', '끝']
    await sendMail(store, ACTOR, { recipient: 'kim', lines }, NOW)
    expect(store.calls.find((c) => c.method === 'insertLetter')?.args).toEqual([
      { recipientId: 'c-kim', senderId: 'c-me', senderName: '철수', sentAt: NOW, lines },
    ])
  })
})

describe('readMail — 편지 읽기', () => {
  it.each([{ line: 'post.c:152', message: '받은 편지가 없습니다.' }])(
    '$line 0통 → 거부',
    async ({ message }) => {
      const store = fakeStore([KIM])
      expect(await readMail(store, KIM._id)).toEqual({ ok: false, message })
    },
  )

  it('2통 → 보낸 순 mail:letters(sentAt은 epoch ms), 읽어도 지우지 않는다', async () => {
    const first = new Date('2026-12-20T00:00:00.000Z')
    const second = new Date('2026-12-21T00:00:00.000Z')
    const store = fakeStore(
      [KIM],
      [
        {
          _id: 'a',
          recipientId: KIM._id,
          senderId: 's1',
          senderName: '영희',
          sentAt: first,
          lines: ['하나'],
        },
        {
          _id: 'b',
          recipientId: KIM._id,
          senderId: 's2',
          senderName: '철수',
          sentAt: second,
          lines: ['둘', ''],
        },
      ],
    )
    const result = await readMail(store, KIM._id)
    expect(result).toEqual({
      ok: true,
      event: {
        type: 'mail:letters',
        letters: [
          { sender: '영희', sentAt: first.getTime(), lines: ['하나'] },
          { sender: '철수', sentAt: second.getTime(), lines: ['둘', ''] },
        ],
      },
    })
    expect(store.count('deleteAllForRecipient')).toBe(0)
    expect(await store.countForRecipient(KIM._id)).toBe(2)
  })

  it('저장된 줄의 금지 문자(\\u0007)는 송출 때 지우고 앞뒤 공백은 보존한다(#338)', async () => {
    const store = fakeStore(
      [KIM],
      [
        {
          _id: 'a',
          recipientId: KIM._id,
          senderId: 's1',
          senderName: '영희',
          sentAt: NOW,
          lines: ['  벨\u0007소리 ', '정상'],
        },
      ],
    )
    const result = await readMail(store, KIM._id)
    if (!result.ok) throw new Error('읽기가 거부됐다')
    expect(result.event).toEqual({
      type: 'mail:letters',
      letters: [{ sender: '영희', sentAt: NOW.getTime(), lines: ['  벨소리 ', '정상'] }],
    })
    expect(serverEventSchema.safeParse(result.event).success).toBe(true)
    expect(mailLettersEventSchema.safeParse(result.event).success).toBe(true)
  })
})

describe('deleteMail — 편지 지우기', () => {
  it.each([
    { line: 'post.c:189', seeded: 0 },
    { line: 'post.c:189', seeded: 3 },
  ])('$line $seeded통 → mail:deleted·deleteAllForRecipient 1회', async ({ seeded }) => {
    const store = fakeStore([KIM], lettersFor(KIM._id, seeded))
    expect(await deleteMail(store, KIM._id)).toEqual({ ok: true, event: { type: 'mail:deleted' } })
    expect(store.count('deleteAllForRecipient')).toBe(1)
    expect(store.letters).toHaveLength(0)
  })
})

describe('저장소 오류 전파', () => {
  it('저장소 throw는 그대로 전파한다', async () => {
    const boom = new Error('db down')
    const store = fakeStore([KIM])
    store.listForRecipient = () => Promise.reject(boom)
    store.findActiveByName = () => Promise.reject(boom)
    store.deleteAllForRecipient = () => Promise.reject(boom)
    await expect(readMail(store, KIM._id)).rejects.toBe(boom)
    await expect(composeMail(store, 'kim')).rejects.toBe(boom)
    await expect(sendMail(store, ACTOR, { recipient: 'kim', lines: ['a'] }, NOW)).rejects.toBe(boom)
    await expect(deleteMail(store, KIM._id)).rejects.toBe(boom)
  })
})
