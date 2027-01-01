import { describe, it, expect } from 'vitest'
import { mailLettersEventSchema, serverEventSchema } from 'shared'
import type { MailLetterInput, MailStore, StoredLetter } from './mailStore.js'
import { composeMail, deleteMail, readMail, sendMail } from './mailService.js'
import { createKeyedSerial } from '../util/keyedSerial.js'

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
    countFromSender: (recipientId, senderId) => {
      record('countFromSender', [recipientId, senderId])
      const own = forRecipient(recipientId).filter((letter) => letter.senderId === senderId)
      return Promise.resolve(own.length)
    },
    deleteAllForRecipient: (recipientId) => {
      record('deleteAllForRecipient', [recipientId])
      for (let i = letters.length - 1; i >= 0; i -= 1) {
        if (letters[i]?.recipientId === recipientId) letters.splice(i, 1)
      }
      return Promise.resolve()
    },
    deleteLetters: (recipientId, letterIds) => {
      record('deleteLetters', [recipientId, letterIds])
      for (let i = letters.length - 1; i >= 0; i -= 1) {
        const letter = letters[i]
        if (letter?.recipientId === recipientId && letterIds.includes(letter._id)) {
          letters.splice(i, 1)
        }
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

/** 받는 사람 앞에 행위자 편지 own통과 다른 보낸이 편지 others통을 미리 넣는다. */
function seeded(own: number, others = 0, to = KIM): FakeStore {
  const mine = lettersFor(to._id, own).map((l) => ({
    ...l,
    _id: `my-${l._id}`,
    senderId: ACTOR.id,
  }))
  return fakeStore([to], [...lettersFor(to._id, others), ...mine])
}

const MAILBOX_FULL = '그 사람의 우편함이 가득 찼습니다.'
const SENDER_FULL = '그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다.'

describe('composeMail — 보내기 시작(③받는 사람)', () => {
  it.each([{ line: 'post.c:54', recipient: '없는이름', message: '그런 사용자는 없습니다.' }])(
    '$line 없는 이름 → 거부(조회 1회)',
    async ({ recipient, message }) => {
      const store = fakeStore([KIM])
      expect(await composeMail(store, ACTOR, recipient)).toEqual({ ok: false, message })
      expect(store.count('findActiveByName')).toBe(1)
    },
  )

  it('있는 이름 kim → 서버가 찾은 저장 이름 Kim으로 mail:composing', async () => {
    const store = fakeStore([KIM])
    expect(await composeMail(store, ACTOR, 'kim')).toEqual({
      ok: true,
      event: { type: 'mail:composing', recipient: 'Kim' },
    })
  })

  it('자기 자신 이름도 통과한다', async () => {
    const store = fakeStore([KIM, { _id: ACTOR.id, name: ACTOR.name }])
    expect(await composeMail(store, ACTOR, ACTOR.name)).toEqual({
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
      const result = await sendMail(
        store,
        ACTOR,
        { recipient: '없는이름', lines: ['안녕'] },
        NOW,
        createKeyedSerial(),
      )
      expect(result).toEqual({ ok: false, message })
      expect(store.count('countForRecipient')).toBe(0)
      expect(store.count('insertLetter')).toBe(0)
    },
  )

  it.each([{ line: 'post.c:93', message: '편지를 보냈습니다.' }])(
    '$line 내용 없는 편지(lines: []) → mail:sent·개수 조회와 저장 0회',
    async () => {
      const store = fakeStore([KIM])
      const result = await sendMail(
        store,
        ACTOR,
        { recipient: 'kim', lines: [] },
        NOW,
        createKeyedSerial(),
      )
      expect(result).toEqual({ ok: true, event: { type: 'mail:sent' } })
      expect(store.count('countForRecipient')).toBe(0)
      expect(store.count('insertLetter')).toBe(0)
    },
  )

  it('우편함 19통 → 저장 1회·mail:sent', async () => {
    const store = fakeStore([KIM], lettersFor(KIM._id, 19))
    const result = await sendMail(
      store,
      ACTOR,
      { recipient: 'kim', lines: ['안녕'] },
      NOW,
      createKeyedSerial(),
    )
    expect(result).toEqual({ ok: true, event: { type: 'mail:sent' } })
    expect(store.count('insertLetter')).toBe(1)
    expect(store.letters.filter((l) => l.recipientId === KIM._id)).toHaveLength(20)
  })

  it('우편함 20통 → "그 사람의 우편함이 가득 찼습니다."·저장 0회', async () => {
    const store = fakeStore([KIM], lettersFor(KIM._id, 20))
    const result = await sendMail(
      store,
      ACTOR,
      { recipient: 'kim', lines: ['안녕'] },
      NOW,
      createKeyedSerial(),
    )
    expect(result).toEqual({ ok: false, message: '그 사람의 우편함이 가득 찼습니다.' })
    expect(store.count('insertLetter')).toBe(0)
  })

  it('저장 인자는 찾은 _id·행위자 id·이름·now·lines다', async () => {
    const store = fakeStore([KIM])
    const lines = ['  들여쓴 줄', '', '끝']
    await sendMail(store, ACTOR, { recipient: 'kim', lines }, NOW, createKeyedSerial())
    expect(store.calls.find((c) => c.method === 'insertLetter')?.args).toEqual([
      { recipientId: 'c-kim', senderId: 'c-me', senderName: '철수', sentAt: NOW, lines },
    ])
  })
})

describe('보낸이별 상한(포트)', () => {
  const cases = [
    { name: '자기 것 4통', own: 4, others: 0, message: null },
    { name: '자기 것 5통', own: 5, others: 0, message: SENDER_FULL },
    { name: '자기 것 0통·남의 것 19통', own: 0, others: 19, message: null },
    { name: '자기 것 0통·남의 것 20통', own: 0, others: 20, message: MAILBOX_FULL },
    { name: '두 상한에 함께 걸림(5+15통)', own: 5, others: 15, message: MAILBOX_FULL },
  ]

  it.each(cases)('확정: $name → $message', async ({ own, others, message }) => {
    const store = seeded(own, others)
    const result = await sendMail(
      store,
      ACTOR,
      { recipient: 'kim', lines: ['안녕'] },
      NOW,
      createKeyedSerial(),
    )
    expect(result).toEqual(
      message === null ? { ok: true, event: { type: 'mail:sent' } } : { ok: false, message },
    )
    expect(store.count('insertLetter')).toBe(message === null ? 1 : 0)
  })

  it.each(cases)('시작: $name → $message, 저장 0회', async ({ own, others, message }) => {
    const store = seeded(own, others)
    expect(await composeMail(store, ACTOR, 'kim')).toEqual(
      message === null
        ? { ok: true, event: { type: 'mail:composing', recipient: 'Kim' } }
        : { ok: false, message },
    )
    expect(store.count('insertLetter')).toBe(0)
  })

  it('자기 자신에게 보내는 편지도 5통이다', async () => {
    const store = seeded(5, 0, { _id: ACTOR.id, name: ACTOR.name })
    const input = { recipient: ACTOR.name, lines: ['안녕'] }
    expect(await sendMail(store, ACTOR, input, NOW, createKeyedSerial())).toEqual({
      ok: false,
      message: SENDER_FULL,
    })
    expect(store.count('insertLetter')).toBe(0)
  })

  it('없는 이름이거나 줄이 없으면 두 건수를 세지 않는다', async () => {
    const store = seeded(5, 15)
    await composeMail(store, ACTOR, '없는이름')
    await sendMail(
      store,
      ACTOR,
      { recipient: '없는이름', lines: ['안녕'] },
      NOW,
      createKeyedSerial(),
    )
    await sendMail(store, ACTOR, { recipient: 'kim', lines: [] }, NOW, createKeyedSerial())
    expect(store.count('findActiveByName')).toBe(3)
    expect(store.count('countForRecipient')).toBe(0)
    expect(store.count('countFromSender')).toBe(0)
  })

  it('보낸이별 조회의 오류를 그대로 던지고 저장하지 않는다', async () => {
    const boom = new Error('db down')
    const store = seeded(0)
    store.countFromSender = () => Promise.reject(boom)
    await expect(composeMail(store, ACTOR, 'kim')).rejects.toBe(boom)
    await expect(
      sendMail(store, ACTOR, { recipient: 'kim', lines: ['a'] }, NOW, createKeyedSerial()),
    ).rejects.toBe(boom)
    expect(store.count('insertLetter')).toBe(0)
  })
})

/** 마이크로태스크 큐를 충분히 비운다. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
}

/**
 * 받는 사람당 개수 조회를 테스트가 놓아줄 때까지 붙잡는다. 개수는 부른 때의 값으로 정해 둔다 —
 * 조회를 마친 뒤 저장하기 전에 다른 보낸이가 끼는 경우를 만든다.
 */
function holdCounts(store: FakeStore, onlyFor?: string) {
  const held: (() => void)[] = []
  const countNow = store.countForRecipient
  store.countForRecipient = async (recipientId) => {
    const count = await countNow(recipientId)
    if (onlyFor === undefined || recipientId === onlyFor) {
      await new Promise<void>((resolve) => {
        held.push(resolve)
      })
    }
    return count
  }
  return {
    /** 지금 붙잡힌 조회 수. */
    waiting: () => held.length,
    /** 붙잡힌 조회가 없어질 때까지 놓아준다. 뒤이어 시작한 조회도 놓아준다. */
    releaseAll: async () => {
      await flush()
      while (held.length > 0) {
        for (const release of held.splice(0)) release()
        await flush()
      }
    },
  }
}

describe('sendMail — 받는 사람별 차례(동시에 보내기)', () => {
  const OTHER = { id: 'c-you', name: '민수' }
  const LEE: Character = { _id: 'c-lee', name: 'Lee' }
  const TO_KIM = { recipient: 'kim', lines: ['안녕'] }
  const SENT = { ok: true, event: { type: 'mail:sent' } }

  it('19통에서 두 보낸이가 함께 보내면 하나만 저장되고 하나는 가득 참을 받는다', async () => {
    const store = fakeStore([KIM], lettersFor(KIM._id, 19))
    const counts = holdCounts(store)
    const turns = createKeyedSerial()

    const results = [ACTOR, OTHER].map((who) => sendMail(store, who, TO_KIM, NOW, turns))
    await counts.releaseAll()

    expect(await Promise.all(results)).toEqual([SENT, { ok: false, message: MAILBOX_FULL }])
    expect(store.letters).toHaveLength(20)
    expect(turns.size()).toBe(0)
  })

  it('앞사람의 저장이 실패하면 그 사람만 오류를 받고 기다리던 사람의 편지는 저장된다', async () => {
    const boom = new Error('db down')
    const store = fakeStore([KIM], lettersFor(KIM._id, 19))
    const insert = store.insertLetter
    store.insertLetter = (letter) =>
      letter.senderId === ACTOR.id ? Promise.reject(boom) : insert(letter)
    const counts = holdCounts(store)
    const turns = createKeyedSerial()

    const results = Promise.allSettled(
      [ACTOR, OTHER].map((who) => sendMail(store, who, TO_KIM, NOW, turns)),
    )
    await flush()
    // 뒷사람은 아직 세지 않고 앞사람을 기다린다
    expect(counts.waiting()).toBe(1)
    await counts.releaseAll()

    expect(await results).toEqual([
      { status: 'rejected', reason: boom },
      { status: 'fulfilled', value: SENT },
    ])
    expect(store.letters).toHaveLength(20)
    expect(store.letters.at(-1)?.senderId).toBe(OTHER.id)
    expect(turns.size()).toBe(0)
  })

  it.each([
    { name: '받는 사람이 다르면', input: { recipient: 'lee', lines: ['안녕'] }, expected: SENT },
    {
      name: '없는 받는 사람이면',
      input: { recipient: '없는이름', lines: ['안녕'] },
      expected: { ok: false, message: '그런 사용자는 없습니다.' },
    },
    { name: '줄이 없으면', input: { recipient: 'kim', lines: [] }, expected: SENT },
  ])('$name 앞 작업이 끝나지 않아도 답한다', async ({ input, expected }) => {
    const store = fakeStore([KIM, LEE])
    const counts = holdCounts(store, KIM._id)
    const turns = createKeyedSerial()
    const first = sendMail(store, ACTOR, TO_KIM, NOW, turns)
    await flush()
    expect(counts.waiting()).toBe(1)

    const answered: unknown[] = []
    const second = sendMail(store, OTHER, input, NOW, turns).then((r) => answered.push(r))
    await flush()

    expect(answered).toEqual([expected])
    expect(counts.waiting()).toBe(1)
    await counts.releaseAll()
    await second
    expect(await first).toEqual(SENT)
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
          { id: 'a', sender: '영희', sentAt: first.getTime(), lines: ['하나'] },
          { id: 'b', sender: '철수', sentAt: second.getTime(), lines: ['둘', ''] },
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
      letters: [{ id: 'a', sender: '영희', sentAt: NOW.getTime(), lines: ['  벨소리 ', '정상'] }],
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

  // 처음부터 통과하는 회귀 시험이다.
  it('letterIds가 undefined이면 deleteAllForRecipient만 부른다', async () => {
    const store = fakeStore([KIM], lettersFor(KIM._id, 3))
    await deleteMail(store, KIM._id, undefined)
    expect(store.calls).toEqual([{ method: 'deleteAllForRecipient', args: [KIM._id] }])
  })

  it('letterIds가 있으면 deleteLetters만 부르고 나머지 편지는 남는다', async () => {
    const store = fakeStore([KIM], lettersFor(KIM._id, 3))
    expect(await deleteMail(store, KIM._id, ['seed0', 'seed2'])).toEqual({
      ok: true,
      event: { type: 'mail:deleted' },
    })
    expect(store.calls).toEqual([{ method: 'deleteLetters', args: [KIM._id, ['seed0', 'seed2']] }])
    expect(store.letters.map((letter) => letter._id)).toEqual(['seed1'])
  })

  it.each([
    { name: '빈 배열', letterIds: [] },
    { name: 'null', letterIds: null as unknown as string[] },
  ])('$name을 직접 넘겨도 모두 지우지 않고 저장소의 검증에 맡긴다', async ({ letterIds }) => {
    const boom = new Error('invalid ids')
    const store = fakeStore([KIM], lettersFor(KIM._id, 3))
    store.deleteLetters = () => Promise.reject(boom)
    await expect(deleteMail(store, KIM._id, letterIds)).rejects.toBe(boom)
    expect(store.count('deleteAllForRecipient')).toBe(0)
    expect(store.letters).toHaveLength(3)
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
    await expect(composeMail(store, ACTOR, 'kim')).rejects.toBe(boom)
    await expect(
      sendMail(store, ACTOR, { recipient: 'kim', lines: ['a'] }, NOW, createKeyedSerial()),
    ).rejects.toBe(boom)
    await expect(deleteMail(store, KIM._id)).rejects.toBe(boom)
  })
})
