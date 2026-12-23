import { describe, it, expect } from 'vitest'
import { mailLettersEventSchema, serverEventSchema, type MailLetterView } from 'shared'
import type { MailStore, StoredLetter } from './mailStore.js'
import { readMail } from './mailService.js'

/**
 * 보낸이 이름의 송출 정규화(mail-sender-cap 스펙 §3.2). 저장 스키마는 이름의 금지 문자를 검사하지
 * 않으므로(#338) 규칙보다 먼저 저장된 이름이 있을 수 있다 — 목록만 돌려주는 가짜로 직접 넣는다.
 */

const NOW = new Date('2026-12-21T05:00:00.000Z')

function storeWith(senderNames: readonly string[]): MailStore {
  const list: StoredLetter[] = senderNames.map((senderName, i) => ({
    _id: `m${i}`,
    senderId: `s${i}`,
    senderName,
    sentAt: NOW,
    lines: ['안녕'],
  }))
  const unused = (): Promise<never> => Promise.reject(new Error('읽기에서 부르지 않는다'))
  return {
    findActiveByName: unused,
    insertLetter: unused,
    listForRecipient: () => Promise.resolve(list),
    hasLetters: unused,
    countForRecipient: unused,
    countFromSender: unused,
    deleteAllForRecipient: unused,
  }
}

/** 저장된 이름들로 편지를 읽어 나간 이름을 돌려준다. 이벤트가 두 스키마를 통과하는지도 본다. */
async function sentNames(...senderNames: string[]): Promise<string[]> {
  const result = await readMail(storeWith(senderNames), 'c-kim')
  if (!result.ok) throw new Error('읽기가 거부됐다')
  expect(mailLettersEventSchema.safeParse(result.event).success).toBe(true)
  expect(serverEventSchema.safeParse(result.event).success).toBe(true)
  const { letters } = result.event as { letters: MailLetterView[] }
  return letters.map((letter) => letter.sender)
}

describe('readMail — 보낸이 이름의 송출', () => {
  it.each([
    ['제어문자', '철\u0007수', '철수'],
    ['양방향 서식 문자', '\u202E철수\u202C', '철수'],
    ['ZWJ', '철\u200D수', '철수'],
    ['폭 0 문자', '철\u200B수', '철수'],
    ['짝 없는 서로게이트', '철수\uD83D', '철수'],
  ])('%s를 지운다', async (_name, stored, sent) => {
    expect(await sentNames(stored)).toEqual([sent])
  })

  it.each([
    ['금지 문자뿐', '\u200B\u202E\u0007'],
    ['지운 뒤 공백뿐', ' \u200B '],
    ['공백뿐', '  '],
    ['자른 뒤 공백뿐', `${' '.repeat(64)}철수`],
  ])('%s인 이름은 "누군가"로 나간다', async (_name, stored) => {
    expect(await sentNames(stored)).toEqual(['누군가'])
  })

  it('64자 경계의 이모지를 반쪽으로 자르지 않는다', async () => {
    const head = '가'.repeat(63)
    expect(await sentNames(`${head}\u{1F600}`, `${head}\u{1F600}나`)).toEqual([
      `${head}\u{1F600}`,
      `${head}\u{1F600}`,
    ])
  })

  it('지운 다음에 자른다 — 금지 문자는 64자에 들지 않는다', async () => {
    expect(await sentNames(`\u200B${'가'.repeat(65)}`)).toEqual(['가'.repeat(64)])
  })

  it('금지 문자가 없는 이름은 앞뒤 공백까지 그대로다', async () => {
    const names = ['철수', 'Kim', '김 철수', ' 철수 ', '\u{1F600}철수']
    expect(await sentNames(...names)).toEqual(names)
  })

  it('이름이 깨진 편지와 정상 편지가 함께 있으면 둘 다 나간다', async () => {
    expect(await sentNames('\u200B', '영희', '철\u202E수')).toEqual(['누군가', '영희', '철수'])
  })
})
