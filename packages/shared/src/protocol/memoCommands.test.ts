import { describe, it, expect } from 'vitest'
import {
  MEMO_INBOX_MAX,
  MEMO_LINE_MAX_BYTES,
  MEMO_PER_SENDER_MAX,
  MEMO_READ_LIMIT,
  MEMO_RECIPIENT_MAX,
  MEMO_TEXT,
  clientCommandSchema,
  memoExceedsLimit,
  memoWriteCommandSchema,
} from './index.js'

/**
 * 메모 명령 스키마(offline-memo-notes 스펙 §3.2·D2·D5). 원문 문구는 원본
 * `command12.c:84-149`(iconv -f euc-kr)과 대조하고, 기대값은 리터럴로 적는다.
 */

const parses = (command: unknown) => memoWriteCommandSchema.safeParse(command).success
const write = (over: Record<string, unknown> = {}) => ({
  type: 'memo:write',
  recipient: '철수',
  text: '안녕',
  ...over,
})

describe('메모 상한 상수', () => {
  it.each([
    ['MEMO_LINE_MAX_BYTES', MEMO_LINE_MAX_BYTES, 80],
    ['MEMO_INBOX_MAX', MEMO_INBOX_MAX, 20],
    ['MEMO_PER_SENDER_MAX', MEMO_PER_SENDER_MAX, 5],
    ['MEMO_READ_LIMIT', MEMO_READ_LIMIT, 40],
    ['MEMO_RECIPIENT_MAX', MEMO_RECIPIENT_MAX, 64],
  ])('%s = %i', (_name, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it('보낸이별 상한은 받는 사람당 상한보다 작다 — 한 사람이 메모함을 다 채우지 못한다', () => {
    expect(MEMO_PER_SENDER_MAX).toBeLessThan(MEMO_INBOX_MAX)
  })
})

describe('문구 표(command12.c)', () => {
  it.each([
    ['W1 :96-99', MEMO_TEXT.usage, '누구에게 어떤 메모를 남기시려고요?'],
    ['W3 :102-107', MEMO_TEXT.noSuchUser, '그런 사용자는 없습니다.'],
    ['W4 :110-114', MEMO_TEXT.tooLong, '메모의 내용이 너무 깁니다.'],
    ['W7 :129-133', MEMO_TEXT.emptyBody, '무슨 말을 남기시려고요?'],
    ['W10 :147', MEMO_TEXT.written, '메모를 남겼습니다.'],
    ['W8 :135-141', MEMO_TEXT.header, ' 에 [{sender}] 님이 남기신 메모 : '],
    ['W9 :142-145', MEMO_TEXT.bodyPrefix, '>>>>> '],
    ['포트 문구 inboxFull', MEMO_TEXT.inboxFull, '그 사람에게 남긴 메모가 너무 많습니다.'],
    [
      '포트 문구 senderFull',
      MEMO_TEXT.senderFull,
      '그 사람에게는 메모를 다섯 건까지만 남겨 둘 수 있습니다.',
    ],
    ['포트 문구 busy', MEMO_TEXT.busy, '메모를 남기고 있습니다. 잠시 후 다시 하세요.'],
    ['포트 문구 internal', MEMO_TEXT.internal, '메모를 처리할 수 없습니다'],
  ])('%s', (_line, actual, expected) => {
    expect(actual).toBe(expected)
  })
})

describe('memo:write', () => {
  it('상관 키 없이도, 있어도 통과시킨다', () => {
    expect(parses(write())).toBe(true)
    expect(parses(write({ id: 'cmd-1' }))).toBe(true)
  })

  it('clientCommandSchema가 받는다', () => {
    expect(clientCommandSchema.safeParse(write()).success).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(parses(write({ extra: 1 }))).toBe(false)
  })

  it.each(['recipient', 'text'])('%s 누락을 거부한다', (key) => {
    expect(parses(write({ [key]: undefined }))).toBe(false)
  })

  it.each([
    [0, false],
    [1, true],
    [64, true],
    [65, false],
  ])('recipient %i자 → %s', (length, expected) => {
    expect(parses(write({ recipient: '가'.repeat(length) }))).toBe(expected)
  })

  it.each([
    ['줄바꿈', '\n'],
    ['RLO', '\u202e'],
    ['ZWJ', '\u200d'],
  ])('recipient의 이름 금지 문자(%s)를 거부한다', (_name, char) => {
    expect(parses(write({ recipient: `철${char}수` }))).toBe(false)
  })

  it.each([
    ['빈 문자열', '', true],
    ['ASCII 80바이트', 'a'.repeat(80), true],
    ['ASCII 81바이트', 'a'.repeat(81), false],
    ['한글 40자(80바이트)', '가'.repeat(40), true],
    ['한글 40자 + ASCII 1자(81바이트)', `${'가'.repeat(40)}a`, false],
  ])('text %s', (_name, text, expected) => {
    expect(parses(write({ text }))).toBe(expected)
  })

  it.each([
    ['줄바꿈', '\n'],
    ['ESC', '\u001b'],
    ['RLO', '\u202e'],
  ])('text의 본문 금지 문자(%s)를 거부한다', (_name, char) => {
    expect(parses(write({ text: `안${char}녕` }))).toBe(false)
  })

  it('text의 ZWJ는 허용한다', () => {
    expect(parses(write({ text: '👨\u200d👩' }))).toBe(true)
  })
})

describe('memoExceedsLimit — 이름 폭 + 공백 1 + 본문 폭 > 80(W4)', () => {
  it.each([
    ['ASCII 77바이트', 'a'.repeat(77), false],
    ['ASCII 78바이트', 'a'.repeat(78), true],
    ['한글 섞인 77바이트', `${'가'.repeat(38)}a`, false],
    ['한글 78바이트', '가'.repeat(39), true],
    ['빈 본문', '', false],
  ])('이름 2바이트 + %s', (_name, text, expected) => {
    expect(memoExceedsLimit('철', text)).toBe(expected)
  })
})
