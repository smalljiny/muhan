import { describe, it, expect } from 'vitest'
import {
  mailComposingEventSchema,
  mailSentEventSchema,
  mailLettersEventSchema,
  mailDeletedEventSchema,
  mailWaitingEventSchema,
  type MailLetterView,
} from '../index.js'

/**
 * 우편 이벤트(post-office-mail 스펙 §3.2·D3). 모두 상태 이벤트라 strict이고 correlationId를
 * 받지 않는다. 편지 목록은 읽기 한도 40통, 편지는 1~40줄이다.
 */

const letter = (lines = ['안녕']): MailLetterView => ({
  id: 'l1',
  sender: '철수',
  sentAt: 0,
  lines,
})
const letters = (list: unknown[]) => ({ type: 'mail:letters', letters: list })
const parsesLetters = (event: unknown) => mailLettersEventSchema.safeParse(event).success

describe('mail:composing', () => {
  const parses = (event: unknown) => mailComposingEventSchema.safeParse(event).success

  it('recipient를 담으면 통과시킨다', () => {
    expect(parses({ type: 'mail:composing', recipient: '철수' })).toBe(true)
  })

  it('recipient 누락을 거부한다', () => {
    expect(parses({ type: 'mail:composing' })).toBe(false)
  })
})

describe.each([
  ['mail:sent', mailSentEventSchema],
  ['mail:deleted', mailDeletedEventSchema],
  ['mail:waiting', mailWaitingEventSchema],
] as const)('%s', (type, schema) => {
  it('type만 있으면 통과시킨다', () => {
    expect(schema.safeParse({ type }).success).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(schema.safeParse({ type, extra: 1 }).success).toBe(false)
  })
})

describe('mail:letters', () => {
  it('letters 1통을 통과시킨다', () => {
    expect(parsesLetters(letters([letter()]))).toBe(true)
  })

  it('letters 40통을 통과시킨다', () => {
    expect(parsesLetters(letters(Array.from({ length: 40 }, () => letter())))).toBe(true)
  })

  it('letters 0통을 거부한다', () => {
    expect(parsesLetters(letters([]))).toBe(false)
  })

  it('letters 41통을 거부한다', () => {
    expect(parsesLetters(letters(Array.from({ length: 41 }, () => letter())))).toBe(false)
  })

  it('편지 lines 1줄·40줄을 통과시킨다', () => {
    expect(parsesLetters(letters([letter(['한 줄'])]))).toBe(true)
    expect(parsesLetters(letters([letter(Array.from({ length: 40 }, () => ''))]))).toBe(true)
  })

  it('편지 lines 0줄을 거부한다', () => {
    expect(parsesLetters(letters([letter([])]))).toBe(false)
  })

  it('편지 lines 41줄을 거부한다', () => {
    expect(parsesLetters(letters([letter(Array.from({ length: 41 }, () => ''))]))).toBe(false)
  })

  it('편지 줄이 80바이트면 거부한다', () => {
    expect(parsesLetters(letters([letter(['가'.repeat(40)])]))).toBe(false)
  })

  it.each([
    ['sentAt 음수', { ...letter(), sentAt: -1 }],
    ['sentAt 실수', { ...letter(), sentAt: 1.5 }],
    ['sender 빈 문자열', { ...letter(), sender: '' }],
    ['편지의 모르는 키', { ...letter(), extra: 1 }],
  ])('%s를 거부한다', (_name, bad) => {
    expect(parsesLetters(letters([bad]))).toBe(false)
  })
})

describe('mail:letters의 편지 id', () => {
  it('id가 없는 편지를 거부한다', () => {
    const withoutId = { sender: '철수', sentAt: 0, lines: ['안녕'] }
    expect(parsesLetters(letters([withoutId]))).toBe(false)
  })

  // 처음부터 통과하는 회귀 시험이다.
  it.each([
    ['빈 문자열', ''],
    ['65자', 'a'.repeat(65)],
    ['숫자', 1],
    ['null', null],
  ])('%s id를 거부한다', (_name, id) => {
    expect(parsesLetters(letters([{ ...letter(), id }]))).toBe(false)
  })

  it.each([
    ['1자', 'a'],
    ['64자', 'a'.repeat(64)],
  ])('%s id를 통과시킨다', (_name, id) => {
    expect(parsesLetters(letters([{ ...letter(), id }]))).toBe(true)
  })
})

describe('mail:letters의 보낸이 이름', () => {
  const parsesSender = (sender: string) => parsesLetters(letters([{ ...letter(), sender }]))

  it.each([
    ['제어문자', '철\u0007수'],
    ['줄바꿈', '철\n수'],
    ['양방향 서식 문자', '철\u202E수'],
    ['ZWJ', '철\u200D수'],
    ['폭 0 문자', '철\u200B수'],
    ['짝 없는 앞 서로게이트', '철수\uD83D'],
    ['짝 없는 뒤 서로게이트', '\uDE00철수'],
  ])('이름에 든 %s — 거부한다', (_name, sender) => {
    expect(parsesSender(sender)).toBe(false)
  })

  it.each([
    ['한글', '철수'],
    ['영문', 'Kim'],
    ['가운데 공백', '김 철수'],
    ['이모지', '철수\u{1F600}'],
    ['64자', '가'.repeat(64)],
    ['이모지 64자(코드 포인트로 센다)', '\u{1F600}'.repeat(64)],
  ])('%s 이름은 통과시킨다', (_name, sender) => {
    expect(parsesSender(sender)).toBe(true)
  })

  it.each([
    ['한글', '가'.repeat(65)],
    ['이모지', '\u{1F600}'.repeat(65)],
  ])('%s 65자를 거부한다', (_name, sender) => {
    expect(parsesSender(sender)).toBe(false)
  })
})

describe('상태 이벤트는 correlationId를 거부한다', () => {
  it.each([
    ['mail:composing', mailComposingEventSchema, { type: 'mail:composing', recipient: '철수' }],
    ['mail:sent', mailSentEventSchema, { type: 'mail:sent' }],
    ['mail:letters', mailLettersEventSchema, letters([letter()])],
    ['mail:deleted', mailDeletedEventSchema, { type: 'mail:deleted' }],
    ['mail:waiting', mailWaitingEventSchema, { type: 'mail:waiting' }],
  ] as const)('%s', (_type, schema, event) => {
    expect(schema.safeParse({ ...event, correlationId: 'c1' }).success).toBe(false)
  })
})
