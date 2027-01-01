import { describe, it, expect } from 'vitest'
import { createMailStore, type MailLetterInput } from './mailStore.js'

/** createMailStore — 이름 조회는 캐릭터 저장소로, 나머지는 우편 저장소로 같은 인자를 넘긴다(OQ7). */
describe('createMailStore', () => {
  function setup() {
    const calls: { target: string; method: string; args: unknown[] }[] = []
    const rec =
      <T>(target: string, method: string, value: T) =>
      (...args: unknown[]): Promise<T> => {
        calls.push({ target, method, args })
        return Promise.resolve(value)
      }
    const letter = {
      _id: 'm1',
      senderId: 's',
      senderName: '영희',
      sentAt: new Date(0),
      lines: ['a'],
    }
    const mails = {
      insertLetter: rec('mails', 'insertLetter', undefined),
      listForRecipient: rec('mails', 'listForRecipient', [letter]),
      hasLetters: rec('mails', 'hasLetters', true),
      countForRecipient: rec('mails', 'countForRecipient', 7),
      countFromSender: rec('mails', 'countFromSender', 3),
      deleteAllForRecipient: rec('mails', 'deleteAllForRecipient', undefined),
      deleteLetters: rec('mails', 'deleteLetters', undefined),
    }
    const characters = {
      findActiveByName: rec('characters', 'findActiveByName', { _id: 'c1', name: 'Kim' }),
    }
    return { calls, letter, store: createMailStore(mails, characters) }
  }

  it('findActiveByName은 캐릭터 저장소로 넘긴다', async () => {
    const { calls, store } = setup()
    expect(await store.findActiveByName('kim')).toEqual({ _id: 'c1', name: 'Kim' })
    expect(calls).toEqual([{ target: 'characters', method: 'findActiveByName', args: ['kim'] }])
  })

  it('나머지 다섯 메서드는 우편 저장소로 같은 인자를 넘긴다', async () => {
    const { calls, letter, store } = setup()
    const input: MailLetterInput = {
      recipientId: 'r1',
      senderId: 's1',
      senderName: '철수',
      sentAt: new Date(1),
      lines: ['x'],
    }
    await store.insertLetter(input)
    expect(await store.listForRecipient('r1')).toEqual([letter])
    expect(await store.hasLetters('r1')).toBe(true)
    expect(await store.countForRecipient('r1')).toBe(7)
    await store.deleteAllForRecipient('r1')
    expect(calls).toEqual([
      { target: 'mails', method: 'insertLetter', args: [input] },
      { target: 'mails', method: 'listForRecipient', args: ['r1'] },
      { target: 'mails', method: 'hasLetters', args: ['r1'] },
      { target: 'mails', method: 'countForRecipient', args: ['r1'] },
      { target: 'mails', method: 'deleteAllForRecipient', args: ['r1'] },
    ])
  })

  it('countFromSender는 우편 저장소로 받는 사람·보낸이 순서 그대로 넘긴다', async () => {
    const { calls, store } = setup()
    expect(await store.countFromSender('r1', 's1')).toBe(3)
    expect(calls).toEqual([{ target: 'mails', method: 'countFromSender', args: ['r1', 's1'] }])
  })

  it('deleteLetters는 우편 저장소의 deleteLetters로 받는 사람과 id 목록을 그대로 넘긴다', async () => {
    const { calls, store } = setup()
    await store.deleteLetters('r1', ['m1', 'm2'])
    expect(calls).toEqual([
      { target: 'mails', method: 'deleteLetters', args: ['r1', ['m1', 'm2']] },
    ])
  })
})
