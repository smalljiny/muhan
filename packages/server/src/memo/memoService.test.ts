import { describe, it, expect, vi } from 'vitest'
import { memoViewSchema } from 'shared'
import type { MemoStore, StoredMemo } from './memoStore.js'
import { toMemoView, writeMemo } from './memoService.js'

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
    expect(await writeMemo(store, ACTOR, { recipient, text }, NOW)).toEqual({
      kind: 'rejected',
      message,
    })
    expect(store.countForRecipient).not.toHaveBeenCalled()
    expect(store.insertMemo).not.toHaveBeenCalled()
  })

  it('W10 :147 찾은 _id·행위자·now·정규화한 본문으로 한 건 저장하고 written', async () => {
    const store = fakeStore()
    const input = { recipient: 'kim', text: '  Hello\n\u0007세상\u200B  ' }
    expect(await writeMemo(store, ACTOR, input, NOW)).toEqual({ kind: 'written' })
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
    expect(await writeMemo(fakeStore(), ACTOR, input, NOW)).toEqual({ kind: 'written' })
  })

  it('W10 :147 자기 자신에게도 남긴다', async () => {
    const store = fakeStore()
    const input = { recipient: ACTOR.name, text: '잊지 말 것' }
    expect(await writeMemo(store, ACTOR, input, NOW)).toEqual({ kind: 'written' })
    expect(store.insertMemo).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ recipientId: ACTOR.id, senderId: ACTOR.id }),
    )
  })
})

describe('writeMemo — 받는 사람당 상한(포트)', () => {
  it('19건이면 남긴다', async () => {
    const store = fakeStore(19)
    expect(await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW)).toEqual({
      kind: 'written',
    })
    expect(store.insertMemo).toHaveBeenCalledOnce()
  })

  it('20건이면 거부하고 저장하지 않는다', async () => {
    const store = fakeStore(20)
    expect(await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW)).toEqual({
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
    expect(await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW)).toEqual({
      kind: 'written',
    })
    expect(store.countFromSender).toHaveBeenCalledExactlyOnceWith('c-kim', 'c-me')
    expect(store.insertMemo).toHaveBeenCalledOnce()
  })

  it.each([5, 6])('자기 메모가 %i건이면 거부하고 저장하지 않는다', async (fromSender) => {
    const store = fakeStore(fromSender, fromSender)
    expect(await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW)).toEqual(
      senderFull,
    )
    expect(store.insertMemo).not.toHaveBeenCalled()
  })

  it('다른 보낸이가 19건을 채웠어도 자기 것이 없으면 남긴다', async () => {
    const store = fakeStore(19, 0)
    expect(await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW)).toEqual({
      kind: 'written',
    })
    expect(store.insertMemo).toHaveBeenCalledOnce()
  })

  it('두 상한에 함께 걸리면 받는 사람당 상한 문구로 거부한다', async () => {
    const store = fakeStore(20, 5)
    expect(await writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW)).toEqual({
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
    expect((await writeMemo(store, ACTOR, { recipient, text }, NOW)).kind).toBe('rejected')
    expect(store.countForRecipient).not.toHaveBeenCalled()
    expect(store.countFromSender).not.toHaveBeenCalled()
  })

  it('자기 자신에게 남기는 메모도 5건이면 거부한다', async () => {
    const store = fakeStore(5, 5)
    const input = { recipient: ACTOR.name, text: '잊지 말 것' }
    expect(await writeMemo(store, ACTOR, input, NOW)).toEqual(senderFull)
    expect(store.countFromSender).toHaveBeenCalledExactlyOnceWith(ACTOR.id, ACTOR.id)
    expect(store.insertMemo).not.toHaveBeenCalled()
  })
})

describe('writeMemo — 저장소 오류', () => {
  it.each(['findActiveByName', 'countForRecipient', 'countFromSender', 'insertMemo'] as const)(
    '%s reject를 그대로 던진다',
    async (method) => {
      const store = fakeStore()
      const failure = new Error('저장소 오류')
      store[method].mockRejectedValueOnce(failure)
      await expect(writeMemo(store, ACTOR, { recipient: 'kim', text: '안녕' }, NOW)).rejects.toBe(
        failure,
      )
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
