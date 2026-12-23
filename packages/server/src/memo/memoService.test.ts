import { describe, it, expect, vi } from 'vitest'
import { memoViewSchema } from 'shared'
import type { MemoInput, MemoStore, StoredMemo } from './memoStore.js'
import { toMemoView, writeMemo } from './memoService.js'
import { createKeyedSerial } from '../util/keyedSerial.js'

/**
 * 메모 쓰기 판정(W3 → W4 → W7 → 포트 상한 둘 → 삽입 → W10)과 송출 정규화.
 * 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command12.c | sed -n '84,149p'`.
 */

const KIM = { _id: 'c-kim', name: 'Kim' }
const ACTOR = { id: 'c-me', name: '철수' }
const NOW = new Date('2026-12-21T05:00:00.000Z')

/** Kim과 행위자만 있는 저장소. count는 받는 사람 앞에 쌓인 메모 수, fromSender는 그중 행위자의 것이다. */
function fakeStore(count = 0, fromSender = 0) {
  const characters = [KIM, { _id: ACTOR.id, name: ACTOR.name }]
  return {
    findActiveByName: vi.fn<MemoStore['findActiveByName']>((name) =>
      Promise.resolve(characters.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? null),
    ),
    insertMemo: vi.fn<MemoStore['insertMemo']>(() => Promise.resolve()),
    countForRecipient: vi.fn<MemoStore['countForRecipient']>(() => Promise.resolve(count)),
    countFromSender: vi.fn<MemoStore['countFromSender']>((_recipientId, senderId) =>
      Promise.resolve(senderId === ACTOR.id ? fromSender : count - fromSender),
    ),
    listForRecipient: vi.fn<MemoStore['listForRecipient']>(() => Promise.resolve([])),
    deleteDelivered: vi.fn<MemoStore['deleteDelivered']>(() => Promise.resolve()),
  }
}

describe('writeMemo — 원본 줄 번호 대조(command12.c)', () => {
  it.each([
    {
      line: 'W3 :102-107',
      name: '없는 사람 + 긴 본문은 길이보다 먼저 거부한다',
      recipient: '없는이름',
      text: '가'.repeat(40),
      message: '그런 사용자는 없습니다.',
    },
    {
      line: 'W4 :110-114',
      name: '공백 80바이트 본문은 빈 본문보다 먼저 거부한다',
      recipient: 'kim',
      text: ' '.repeat(80),
      message: '메모의 내용이 너무 깁니다.',
    },
    {
      line: 'W4 :110-114',
      name: '이름 3 + 공백 1 + 본문 77바이트(81)를 거부한다',
      recipient: 'kim',
      text: 'a'.repeat(77),
      message: '메모의 내용이 너무 깁니다.',
    },
    {
      line: 'W7 :129-133',
      name: '짧은 공백 본문을 거부한다',
      recipient: 'kim',
      text: '   ',
      message: '무슨 말을 남기시려고요?',
    },
    {
      line: 'W7 :129-133',
      name: '빈 문자열 본문을 거부한다',
      recipient: 'kim',
      text: '',
      message: '무슨 말을 남기시려고요?',
    },
  ])('$line $name', async ({ recipient, text, message }) => {
    // 상한도 넘긴 상태라 상한 판정이 앞서면 문구가 달라진다.
    const store = fakeStore(20)
    expect(await writeMemo(store, ACTOR, { recipient, text }, NOW, createKeyedSerial())).toEqual({
      kind: 'rejected',
      message,
    })
    expect(store.countForRecipient).not.toHaveBeenCalled()
    expect(store.insertMemo).not.toHaveBeenCalled()
  })

  it('W10 :147 찾은 _id·행위자·now·정규화한 본문으로 한 건 저장하고 written', async () => {
    const store = fakeStore()
    const input = { recipient: 'kim', text: '  Hello\n\u0007세상\u200B  ' }
    expect(await writeMemo(store, ACTOR, input, NOW, createKeyedSerial())).toEqual({
      kind: 'written',
    })
    expect(store.countForRecipient).toHaveBeenCalledExactlyOnceWith('c-kim')
    expect(store.insertMemo).toHaveBeenCalledExactlyOnceWith({
      recipientId: 'c-kim',
      senderId: 'c-me',
      senderName: '철수',
      sentAt: NOW,
      text: 'Hello 세상',
    })
  })

  it('W4 :110-114 이름 3 + 공백 1 + 본문 76바이트(80)는 남긴다', async () => {
    const input = { recipient: 'kim', text: 'a'.repeat(76) }
    expect(await writeMemo(fakeStore(), ACTOR, input, NOW, createKeyedSerial())).toEqual({
      kind: 'written',
    })
  })

  it('W10 :147 자기 자신에게도 남긴다', async () => {
    const store = fakeStore()
    const input = { recipient: ACTOR.name, text: '잊지 말 것' }
    expect(await writeMemo(store, ACTOR, input, NOW, createKeyedSerial())).toEqual({
      kind: 'written',
    })
    expect(store.insertMemo).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ recipientId: ACTOR.id, senderId: ACTOR.id }),
    )
  })
})

describe('writeMemo — 받는 사람당 상한(포트)', () => {
  it('19건이면 남긴다', async () => {
    const store = fakeStore(19)
    expect(
      await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW, createKeyedSerial()),
    ).toEqual({
      kind: 'written',
    })
    expect(store.insertMemo).toHaveBeenCalledOnce()
  })

  it('20건이면 거부하고 저장하지 않는다', async () => {
    const store = fakeStore(20)
    expect(
      await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW, createKeyedSerial()),
    ).toEqual({
      kind: 'rejected',
      message: '그 사람에게 남긴 메모가 너무 많습니다.',
    })
    expect(store.insertMemo).not.toHaveBeenCalled()
  })
})

describe('writeMemo — 보낸이별 상한(포트)', () => {
  const senderFull = {
    kind: 'rejected',
    message: '그 사람에게는 메모를 다섯 건까지만 남겨 둘 수 있습니다.',
  }

  it('자기 메모가 4건이면 남긴다', async () => {
    const store = fakeStore(4, 4)
    expect(
      await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW, createKeyedSerial()),
    ).toEqual({
      kind: 'written',
    })
    expect(store.countFromSender).toHaveBeenCalledExactlyOnceWith('c-kim', 'c-me')
    expect(store.insertMemo).toHaveBeenCalledOnce()
  })

  it.each([5, 6])('자기 메모가 %i건이면 거부하고 저장하지 않는다', async (fromSender) => {
    const store = fakeStore(fromSender, fromSender)
    expect(
      await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW, createKeyedSerial()),
    ).toEqual(senderFull)
    expect(store.insertMemo).not.toHaveBeenCalled()
  })

  it('다른 보낸이가 19건을 채웠어도 자기 것이 없으면 남긴다', async () => {
    const store = fakeStore(19, 0)
    expect(
      await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW, createKeyedSerial()),
    ).toEqual({
      kind: 'written',
    })
    expect(store.insertMemo).toHaveBeenCalledOnce()
  })

  it('두 상한에 함께 걸리면 받는 사람당 상한 문구로 거부한다', async () => {
    const store = fakeStore(20, 5)
    expect(
      await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW, createKeyedSerial()),
    ).toEqual({
      kind: 'rejected',
      message: '그 사람에게 남긴 메모가 너무 많습니다.',
    })
    expect(store.insertMemo).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'W3 없는 사람', recipient: '없는이름', text: '안녕' },
    { name: 'W4 긴 본문', recipient: 'kim', text: 'a'.repeat(77) },
    { name: 'W7 빈 본문', recipient: 'kim', text: '   ' },
  ])('$name이면 두 건수를 세지 않는다', async ({ recipient, text }) => {
    const store = fakeStore(20, 5)
    expect(
      (await writeMemo(store, ACTOR, { recipient, text }, NOW, createKeyedSerial())).kind,
    ).toBe('rejected')
    expect(store.countForRecipient).not.toHaveBeenCalled()
    expect(store.countFromSender).not.toHaveBeenCalled()
  })

  it('자기 자신에게 남기는 메모도 5건이면 거부한다', async () => {
    const store = fakeStore(5, 5)
    const input = { recipient: ACTOR.name, text: '잊지 말 것' }
    expect(await writeMemo(store, ACTOR, input, NOW, createKeyedSerial())).toEqual(senderFull)
    expect(store.countFromSender).toHaveBeenCalledExactlyOnceWith(ACTOR.id, ACTOR.id)
    expect(store.insertMemo).not.toHaveBeenCalled()
  })
})

/** 마이크로태스크 큐를 충분히 비운다. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
}

/** 저장한 메모를 실제로 세는 저장소. Kim 앞에 `seeded`건이 서로 다른 보낸이의 것으로 쌓여 있다. */
function memoryStore(seeded: number) {
  const characters = [KIM, { _id: 'c-lee', name: 'Lee' }]
  const memos: MemoInput[] = Array.from({ length: seeded }, (_, i) => ({
    recipientId: KIM._id,
    senderId: `c-old-${i}`,
    senderName: '옛사람',
    sentAt: new Date(0),
    text: '먼저 남긴 메모',
  }))
  const store: MemoStore = {
    findActiveByName: (name) =>
      Promise.resolve(characters.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? null),
    insertMemo: (memo) => {
      memos.push(memo)
      return Promise.resolve()
    },
    countForRecipient: (to) => Promise.resolve(memos.filter((m) => m.recipientId === to).length),
    countFromSender: (to, from) =>
      Promise.resolve(memos.filter((m) => m.recipientId === to && m.senderId === from).length),
    listForRecipient: () => Promise.resolve([]),
    deleteDelivered: () => Promise.resolve(),
  }
  return { store, memos }
}

/**
 * Kim의 개수 조회를 테스트가 놓아줄 때까지 붙잡는다. 개수는 부른 때의 값으로 정해 둔다 —
 * 조회를 마친 뒤 저장하기 전에 다른 보낸이가 끼는 경우를 만든다.
 */
function holdKimCounts(store: MemoStore) {
  const held: (() => void)[] = []
  const countNow = store.countForRecipient
  store.countForRecipient = async (recipientId) => {
    const count = await countNow(recipientId)
    if (recipientId === KIM._id) {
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

describe('writeMemo — 받는 사람별 차례(동시에 남기기)', () => {
  const OTHER = { id: 'c-you', name: '민수' }
  const TO_KIM = { recipient: 'kim', text: '안녕' }
  const WRITTEN = { kind: 'written' }

  it('19건에서 두 보낸이가 함께 남기면 하나만 저장되고 하나는 가득 참을 받는다', async () => {
    const { store, memos } = memoryStore(19)
    const counts = holdKimCounts(store)
    const turns = createKeyedSerial()

    const results = [ACTOR, OTHER].map((who) => writeMemo(store, who, TO_KIM, NOW, turns))
    await counts.releaseAll()

    expect(await Promise.all(results)).toEqual([
      WRITTEN,
      { kind: 'rejected', message: '그 사람에게 남긴 메모가 너무 많습니다.' },
    ])
    expect(memos).toHaveLength(20)
    expect(turns.size()).toBe(0)
  })

  it('앞사람의 저장이 실패하면 그 사람만 오류를 받고 기다리던 사람의 메모는 저장된다', async () => {
    const boom = new Error('db down')
    const { store, memos } = memoryStore(19)
    const insert = store.insertMemo
    store.insertMemo = (memo) => (memo.senderId === ACTOR.id ? Promise.reject(boom) : insert(memo))
    const counts = holdKimCounts(store)
    const turns = createKeyedSerial()

    const results = Promise.allSettled(
      [ACTOR, OTHER].map((who) => writeMemo(store, who, TO_KIM, NOW, turns)),
    )
    await flush()
    // 뒷사람은 아직 세지 않고 앞사람을 기다린다
    expect(counts.waiting()).toBe(1)
    await counts.releaseAll()

    expect(await results).toEqual([
      { status: 'rejected', reason: boom },
      { status: 'fulfilled', value: WRITTEN },
    ])
    expect(memos).toHaveLength(20)
    expect(memos.at(-1)?.senderId).toBe(OTHER.id)
    expect(turns.size()).toBe(0)
  })

  it.each([
    { name: '받는 사람이 다르면', input: { recipient: 'lee', text: '안녕' }, expected: WRITTEN },
    {
      name: '없는 받는 사람이면',
      input: { recipient: '없는이름', text: '안녕' },
      expected: { kind: 'rejected', message: '그런 사용자는 없습니다.' },
    },
    {
      name: '본문이 너무 길면',
      input: { recipient: 'kim', text: 'a'.repeat(77) },
      expected: { kind: 'rejected', message: '메모의 내용이 너무 깁니다.' },
    },
    {
      name: '본문이 비면',
      input: { recipient: 'kim', text: '   ' },
      expected: { kind: 'rejected', message: '무슨 말을 남기시려고요?' },
    },
  ])('$name 앞 작업이 끝나지 않아도 답한다', async ({ input, expected }) => {
    const { store } = memoryStore(0)
    const counts = holdKimCounts(store)
    const turns = createKeyedSerial()
    const first = writeMemo(store, ACTOR, TO_KIM, NOW, turns)
    await flush()
    expect(counts.waiting()).toBe(1)

    const answered: unknown[] = []
    const second = writeMemo(store, OTHER, input, NOW, turns).then((r) => answered.push(r))
    await flush()

    expect(answered).toEqual([expected])
    expect(counts.waiting()).toBe(1)
    await counts.releaseAll()
    await second
    expect(await first).toEqual(WRITTEN)
  })
})

describe('writeMemo — 저장소 오류', () => {
  it.each(['findActiveByName', 'countForRecipient', 'countFromSender', 'insertMemo'] as const)(
    '%s reject를 그대로 던진다',
    async (method) => {
      const store = fakeStore()
      const failure = new Error('저장소 오류')
      store[method].mockRejectedValueOnce(failure)
      await expect(
        writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW, createKeyedSerial()),
      ).rejects.toBe(failure)
    },
  )
})

describe('toMemoView — 송출 정규화(#338)', () => {
  const stored = (over: Partial<StoredMemo> = {}): StoredMemo => ({
    _id: 'm1',
    senderId: 's1',
    senderName: '영희',
    sentAt: NOW,
    text: '안녕',
    ...over,
  })

  it('이름·epoch ms·본문만 싣는다', () => {
    expect(toMemoView(stored())).toEqual({ sender: '영희', sentAt: NOW.getTime(), text: '안녕' })
  })

  it.each([
    ['금지 문자를 지운다', '벨\u200B소\u202E리', '벨소리'],
    ['80바이트로 자르고 반쪽 글자를 버린다', `a${'가'.repeat(40)}`, `a${'가'.repeat(39)}`],
    ['다 지워지면 빈 본문을 돌려준다', '\u200B\u0007', ''],
  ])('본문 — %s', (_name, text, expected) => {
    const view = toMemoView(stored({ text }))
    expect(view.text).toBe(expected)
    expect(memoViewSchema.safeParse(view).success).toBe(true)
  })

  it.each([
    ['64자를 넘는 이름을 자른다', '가'.repeat(65), '가'.repeat(64)],
    ['이모지도 한 글자로 센다', `${'a'.repeat(63)}😀나`, `${'a'.repeat(63)}😀`],
  ])('이름 — %s', (_name, senderName, expected) => {
    const view = toMemoView(stored({ senderName }))
    expect(view.sender).toBe(expected)
    expect(memoViewSchema.safeParse(view).success).toBe(true)
  })
})
