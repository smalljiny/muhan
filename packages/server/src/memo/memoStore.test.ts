import { describe, it, expect, vi } from 'vitest'
import { createMemoStore, type MemoInput, type StoredMemo } from './memoStore.js'

/** createMemoStore — 이름 조회는 캐릭터 저장소로, 나머지는 메모 저장소로 같은 인자를 넘긴다. */
describe('createMemoStore', () => {
  function setup() {
    const memo: StoredMemo = {
      _id: 'm1',
      senderId: 's1',
      senderName: '영희',
      sentAt: new Date(0),
      text: '안녕',
    }
    const found = { _id: 'c1', name: 'Kim' }
    const list = [memo]
    const memos = {
      insertMemo: vi.fn().mockResolvedValue(undefined),
      countForRecipient: vi.fn().mockResolvedValue(7),
      countFromSender: vi.fn().mockResolvedValue(3),
      listForRecipient: vi.fn().mockResolvedValue(list),
      deleteDelivered: vi.fn().mockResolvedValue(undefined),
    }
    const characters = { findActiveByName: vi.fn().mockResolvedValue(found) }
    return { memos, characters, found, list, store: createMemoStore(memos, characters) }
  }

  it('findActiveByName은 캐릭터 저장소로 넘기고 결과를 그대로 돌려준다', async () => {
    const { characters, found, store } = setup()

    expect(await store.findActiveByName('kim')).toBe(found)
    expect(characters.findActiveByName.mock.calls).toEqual([['kim']])
  })

  it('나머지 네 메서드는 메모 저장소로 같은 인자를 넘기고 결과를 그대로 돌려준다', async () => {
    const { memos, list, store } = setup()
    const input: MemoInput = {
      recipientId: 'r1',
      senderId: 's1',
      senderName: '철수',
      sentAt: new Date(1),
      text: 'x',
    }
    const ids = ['m1', 'm2']

    await expect(store.insertMemo(input)).resolves.toBeUndefined()
    expect(await store.countForRecipient('r1')).toBe(7)
    expect(await store.listForRecipient('r2')).toBe(list)
    await expect(store.deleteDelivered('r3', ids)).resolves.toBeUndefined()

    expect(memos.insertMemo.mock.calls).toEqual([[input]])
    expect(memos.insertMemo.mock.calls[0]?.[0]).toBe(input)
    expect(memos.countForRecipient.mock.calls).toEqual([['r1']])
    expect(memos.listForRecipient.mock.calls).toEqual([['r2']])
    expect(memos.deleteDelivered.mock.calls).toEqual([['r3', ids]])
    expect(memos.deleteDelivered.mock.calls[0]?.[1]).toBe(ids)
  })

  it('countFromSender는 메모 저장소로 받는 사람·보낸이 순서 그대로 넘긴다', async () => {
    const { memos, store } = setup()

    expect(await store.countFromSender('r1', 's1')).toBe(3)
    expect(memos.countFromSender.mock.calls).toEqual([['r1', 's1']])
  })
})
