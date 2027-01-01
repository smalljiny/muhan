import { describe, it, expect } from 'vitest'
import {
  MAILBOX_MAX_LETTERS,
  MAILBOX_READ_LIMIT,
  MAIL_MAX_LINES,
  MAIL_LINE_MAX_BYTES,
  MAIL_PER_SENDER_MAX,
  MAIL_RECIPIENT_MAX,
  MAIL_TEXT,
  mailLineSchema,
  mailRecipientSchema,
  mailComposeCommandSchema,
  mailSendCommandSchema,
  mailReadCommandSchema,
  mailDeleteCommandSchema,
} from '../index.js'

/**
 * 우편 명령 스키마(post-office-mail 스펙 §3.2·D3·D7·D10). 원문 문구는 원본
 * `post.c:28-194`·`player.c:245-255`(iconv -f euc-kr)과 대조하고, 기대값은 리터럴로 적는다.
 */

const HANGUL = '가'

describe('우편 상한 상수', () => {
  it.each([
    ['MAILBOX_MAX_LETTERS', MAILBOX_MAX_LETTERS, 20],
    ['MAIL_PER_SENDER_MAX', MAIL_PER_SENDER_MAX, 5],
    ['MAILBOX_READ_LIMIT', MAILBOX_READ_LIMIT, 40],
    ['MAIL_MAX_LINES', MAIL_MAX_LINES, 40],
    ['MAIL_LINE_MAX_BYTES', MAIL_LINE_MAX_BYTES, 79],
    ['MAIL_RECIPIENT_MAX', MAIL_RECIPIENT_MAX, 64],
  ])('%s = %i', (_name, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it('보낸이별 상한은 받는 사람당 상한보다 작다 — 한 사람이 우편함을 다 채우지 못한다', () => {
    expect(MAIL_PER_SENDER_MAX).toBeLessThan(MAILBOX_MAX_LETTERS)
  })
})

describe('원문 문구 표(post.c·player.c)', () => {
  const rows: { line: string; actual: string; expected: string }[] = [
    {
      line: 'post.c:40',
      actual: MAIL_TEXT.notPostOfficeSend,
      expected: '여기는 우체국이 아닙니다.',
    },
    { line: 'post.c:45', actual: MAIL_TEXT.noRecipient, expected: '누구한테 편지를 보내시려구요?' },
    { line: 'post.c:54', actual: MAIL_TEXT.noSuchUser, expected: '그런 사용자는 없습니다.' },
    {
      line: 'post.c:60',
      actual: MAIL_TEXT.composePrompt,
      expected: '편지 내용을 입력하십시요. 문장처음에 [.]을 치시면 편지쓰기를 종료합니다.',
    },
    {
      line: 'post.c:60',
      actual: MAIL_TEXT.composeLineLimit,
      expected: '각 행은 80자를 넘길 수 없습니다.',
    },
    { line: 'post.c:93', actual: MAIL_TEXT.sent, expected: '편지를 보냈습니다.' },
    { line: 'post.c:144', actual: MAIL_TEXT.notPostOffice, expected: '이곳은 우체국이 아닙니다.' },
    { line: 'post.c:152', actual: MAIL_TEXT.noLetters, expected: '받은 편지가 없습니다.' },
    { line: 'post.c:183', actual: MAIL_TEXT.notPostOffice, expected: '이곳은 우체국이 아닙니다.' },
    { line: 'post.c:189', actual: MAIL_TEXT.deleted, expected: '편지가 삭제되었습니다.' },
    {
      line: 'player.c:253',
      actual: MAIL_TEXT.waiting,
      expected: '*** 우체국에 편지가 와있습니다.',
    },
    { line: 'port', actual: MAIL_TEXT.mailboxFull, expected: '그 사람의 우편함이 가득 찼습니다.' },
    {
      line: 'port',
      actual: MAIL_TEXT.senderFull,
      expected: '그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다.',
    },
    {
      line: 'port',
      actual: MAIL_TEXT.tooLong,
      expected: '편지가 너무 깁니다. 줄 처음에 [.]을 치면 보냅니다.',
    },
    {
      line: 'port',
      actual: MAIL_TEXT.busy,
      expected: '우편 일을 보고 있습니다. 잠시 후 다시 하세요.',
    },
  ]

  it.each(rows)('$line → $expected', ({ actual, expected }) => {
    expect(actual).toBe(expected)
  })

  it('문구 키는 원문 10개 + 포트 4개다', () => {
    expect(Object.keys(MAIL_TEXT)).toHaveLength(14)
  })
})

describe('mailLineSchema', () => {
  const parses = (line: string) => mailLineSchema.safeParse(line).success

  it.each([
    ['빈 줄', ''],
    ['ASCII 79자(79바이트)', 'a'.repeat(79)],
    ['한글 39자(78바이트)', HANGUL.repeat(39)],
    ["'a' + 한글 39자(79바이트)", 'a' + HANGUL.repeat(39)],
    ['앞뒤 공백', '  앞뒤  '],
    ['ZWJ 포함', 'a\u200Db'],
  ])('%s를 통과시킨다', (_name, line) => {
    expect(parses(line)).toBe(true)
  })

  it.each([
    ['ASCII 80자(80바이트)', 'a'.repeat(80)],
    ['한글 40자(80바이트)', HANGUL.repeat(40)],
    ['벨 제어문자', 'a\u0007b'],
    ['줄 구분자 U+2028', 'a\u2028b'],
  ])('%s를 거부한다', (_name, line) => {
    expect(parses(line)).toBe(false)
  })
})

describe('mailRecipientSchema', () => {
  const parses = (name: string) => mailRecipientSchema.safeParse(name).success

  it.each([
    ['1자', '철'],
    ['64자', 'a'.repeat(64)],
  ])('%s를 통과시킨다', (_name, name) => {
    expect(parses(name)).toBe(true)
  })

  it.each([
    ['빈 이름', ''],
    ['65자', 'a'.repeat(65)],
    ['ZWJ(이름 금지)', 'a\u200Db'],
    ['벨 제어문자', 'a\u0007'],
  ])('%s를 거부한다', (_name, name) => {
    expect(parses(name)).toBe(false)
  })
})

describe('mail:compose', () => {
  const parses = (cmd: unknown) => mailComposeCommandSchema.safeParse(cmd).success

  it('type만 있어도 통과시킨다', () => {
    expect(parses({ type: 'mail:compose' })).toBe(true)
  })

  it.each([
    ['recipient 1자', '철'],
    ['recipient 64자', 'a'.repeat(64)],
  ])('%s를 통과시킨다', (_name, recipient) => {
    expect(parses({ type: 'mail:compose', recipient })).toBe(true)
  })

  it.each([
    ['recipient 빈 문자열', ''],
    ['recipient 65자', 'a'.repeat(65)],
    ['recipient ZWJ(이름 금지)', 'a\u200Db'],
    ['recipient 벨 제어문자', 'a\u0007'],
  ])('%s를 거부한다', (_name, recipient) => {
    expect(parses({ type: 'mail:compose', recipient })).toBe(false)
  })

  it('id를 선택으로 받는다', () => {
    expect(parses({ type: 'mail:compose', recipient: '철수', id: 'c1' })).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(parses({ type: 'mail:compose', extra: 1 })).toBe(false)
  })
})

describe('mail:send', () => {
  const parses = (cmd: unknown) => mailSendCommandSchema.safeParse(cmd).success
  const send = (lines: string[]) => ({ type: 'mail:send', recipient: '철수', lines })

  it('lines 빈 배열을 통과시킨다', () => {
    expect(parses(send([]))).toBe(true)
  })

  it('40줄을 통과시킨다', () => {
    expect(parses(send(Array.from({ length: 40 }, () => '줄')))).toBe(true)
  })

  it('41줄을 거부한다', () => {
    expect(parses(send(Array.from({ length: 41 }, () => '줄')))).toBe(false)
  })

  it('79바이트 줄을 통과시킨다', () => {
    expect(parses(send(['a'.repeat(79)]))).toBe(true)
  })

  it('80바이트 줄이 하나라도 있으면 거부한다', () => {
    expect(parses(send(['짧은 줄', HANGUL.repeat(40)]))).toBe(false)
  })

  it('recipient 누락을 거부한다', () => {
    expect(parses({ type: 'mail:send', lines: [] })).toBe(false)
  })

  it('id를 선택으로 받는다', () => {
    expect(parses({ ...send([]), id: 'c2' })).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(parses({ ...send([]), extra: 1 })).toBe(false)
  })
})

describe.each([
  ['mail:read', mailReadCommandSchema],
  ['mail:delete', mailDeleteCommandSchema],
] as const)('%s', (type, schema) => {
  const parses = (cmd: unknown) => schema.safeParse(cmd).success

  it('type만 있으면 통과시킨다', () => {
    expect(parses({ type })).toBe(true)
  })

  it('id를 선택으로 받는다', () => {
    expect(parses({ type, id: 'c3' })).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(parses({ type, recipient: '철수' })).toBe(false)
  })
})

describe('mail:delete의 letterIds — 지울 편지의 id', () => {
  const parse = (letterIds: unknown) =>
    mailDeleteCommandSchema.safeParse({ type: 'mail:delete', letterIds })
  const ids = (length: number) => Array.from({ length }, (_, i) => `letter-${i}`)

  it.each([
    ['1개', ['a']],
    ['40개', ids(40)],
    ['64자 id', ['a'.repeat(64)]],
    ['중복 id', ['a', 'a']],
  ])('받아 그대로 싣는다 — %s', (_name, letterIds) => {
    expect(parse(letterIds).data).toEqual({ type: 'mail:delete', letterIds })
  })

  it.each([
    ['빈 배열', []],
    ['41개', ids(41)],
    ['빈 문자열', ['a', '']],
    ['65자 id', ['a'.repeat(65)]],
    ['문자열이 아닌 원소', [1]],
    ['객체 원소', [{ $ne: null }]],
    ['null', null],
    ['배열이 아닌 문자열', 'a'],
  ])('letterIds의 오류로 거부한다 — %s', (_name, letterIds) => {
    const result = parse(letterIds)
    expect(result.success).toBe(false)
    // 모르는 키라서가 아니라 letterIds의 값 때문에 거부된다.
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(['letterIds'])
  })

  // 처음부터 통과하는 회귀 시험이다.
  it('mail:read는 letterIds를 거부한다', () => {
    expect(mailReadCommandSchema.safeParse({ type: 'mail:read', letterIds: ['a'] }).success).toBe(
      false,
    )
  })
})
