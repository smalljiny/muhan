import { describe, it, expect } from 'vitest'
import {
  ALIAS_MAX_COUNT,
  ALIAS_NAME_MAX_BYTES,
  ALIAS_LINE_MAX_BYTES,
  ALIAS_EXPANDED_MAX_BYTES,
  ALIAS_SEGMENT_MAX,
  ALIAS_BODY_MAX,
  ALIAS_DELETE_NAME_MAX,
  ALIAS_TEXT,
  ALIAS_LIST_NAME_WIDTH,
  aliasListCommandSchema,
  aliasDefineCommandSchema,
  aliasDeleteCommandSchema,
} from '../index.js'

/**
 * 줄임말 명령 스키마(command-aliases 스펙 §3.2·D4·D6·D7·D18). 상한·원문 문구는 원본
 * `alias.c:133-228`(iconv -f euc-kr)과 대조하고, 기대값은 리터럴로 적는다.
 */

describe('줄임말 상한 상수', () => {
  it.each([
    ['ALIAS_MAX_COUNT', ALIAS_MAX_COUNT, 50],
    ['ALIAS_NAME_MAX_BYTES', ALIAS_NAME_MAX_BYTES, 14],
    ['ALIAS_LINE_MAX_BYTES', ALIAS_LINE_MAX_BYTES, 70],
    ['ALIAS_EXPANDED_MAX_BYTES', ALIAS_EXPANDED_MAX_BYTES, 255],
    ['ALIAS_SEGMENT_MAX', ALIAS_SEGMENT_MAX, 64],
    ['ALIAS_BODY_MAX', ALIAS_BODY_MAX, 256],
    ['ALIAS_DELETE_NAME_MAX', ALIAS_DELETE_NAME_MAX, 64],
  ])('%s = %i', (_name, actual, expected) => {
    expect(actual).toBe(expected)
  })
})

describe('원문 문구 표(alias.c)', () => {
  const rows: { line: string; actual: string | number; expected: string | number }[] = [
    { line: ':139', actual: ALIAS_TEXT.full, expected: '더이상 줄임말을 설정할 수 없습니다.' },
    { line: ':165', actual: ALIAS_TEXT.none, expected: '설정된 줄임말이 없습니다.' },
    { line: ':168', actual: ALIAS_TEXT.listHeader, expected: '줄임말:' },
    { line: ':170', actual: ALIAS_LIST_NAME_WIDTH, expected: 14 },
    { line: ':187', actual: ALIAS_TEXT.deleted, expected: '줄임말이 삭제되었습니다.' },
    {
      line: ':191',
      actual: ALIAS_TEXT.notFound,
      expected: '그 이름으로 설정된 줄임말이 없습니다.',
    },
    {
      line: ':197',
      actual: ALIAS_TEXT.reservedName,
      expected: '그 코드로는 줄임말로 설정할 수 없습니다.',
    },
    { line: ':201', actual: ALIAS_TEXT.nameTooLong, expected: '줄임말의 길이가 너무 깁니다.' },
    { line: ':206', actual: ALIAS_TEXT.duplicate, expected: '그 줄임말은 이미 설정되어 있습니다.' },
    {
      line: ':213',
      actual: ALIAS_TEXT.lineTooLong,
      expected: '줄임말의 전체적 길이가 너무 깁니다.',
    },
    { line: ':225', actual: ALIAS_TEXT.set, expected: '줄임말이 설정되었습니다.' },
  ]

  it.each(rows)('alias.c$line 원문과 같다', ({ actual, expected }) => {
    expect(actual).toBe(expected)
  })

  it('원문 표는 11행이다', () => {
    expect(rows).toHaveLength(11)
    expect(Object.values(ALIAS_TEXT).every((value) => typeof value === 'string')).toBe(true)
    expect(Object.keys(ALIAS_TEXT)).toHaveLength(10)
  })
})

describe('alias:list', () => {
  const parses = (cmd: unknown) => aliasListCommandSchema.safeParse(cmd).success

  it.each(['show', 'sync'])('purpose %s를 통과시킨다', (purpose) => {
    expect(parses({ type: 'alias:list', purpose })).toBe(true)
  })

  it('purpose 누락을 거부한다', () => {
    expect(parses({ type: 'alias:list' })).toBe(false)
  })

  it("purpose 'all'을 거부한다", () => {
    expect(parses({ type: 'alias:list', purpose: 'all' })).toBe(false)
  })

  it('id는 선택이다', () => {
    expect(parses({ type: 'alias:list', purpose: 'show', id: 'c1' })).toBe(true)
  })
})

describe('alias:define', () => {
  const parses = (cmd: unknown) => aliasDefineCommandSchema.safeParse(cmd).success
  const define = (name: string, body = '공') => ({ type: 'alias:define', name, body })

  it.each([
    ['한 글자 자모', 'ㄱ'],
    ['한글 7자(14바이트)', '가나다라마바사'],
    ['ASCII 14자', 'abcdefghijklmn'],
  ])('이름 %s를 통과시킨다', (_label, name) => {
    expect(parses(define(name))).toBe(true)
  })

  it.each([
    ['한글 8자(16바이트)', '가나다라마바사아'],
    ['ASCII 15자', 'abcdefghijklmno'],
    ['빈 이름', ''],
    ['예약 코드 ~!', '~!'],
    ['공백 포함', 'a b'],
    ['# 포함', 'a#b'],
    ['폭 0 공백 포함', 'a\u200Bb'],
    ['ZWJ 포함(이름 금지)', 'a\u200Db'],
  ])('이름 %s를 거부한다', (_label, name) => {
    expect(parses(define(name))).toBe(false)
  })

  it('본문 256자를 통과시킨다', () => {
    expect(parses(define('a', 'x'.repeat(256)))).toBe(true)
  })

  it.each([
    ['257자', 'x'.repeat(257)],
    ['빈 본문', ''],
    ['제어문자 포함', 'a\u0007b'],
  ])('본문 %s를 거부한다', (_label, body) => {
    expect(parses(define('a', body))).toBe(false)
  })

  it('본문의 ZWJ는 통과시킨다', () => {
    expect(parses(define('a', 'a\u200Db'))).toBe(true)
  })

  it('id는 선택이다', () => {
    expect(parses({ ...define('a'), id: 'c1' })).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(parses({ ...define('a'), extra: 1 })).toBe(false)
  })
})

describe('alias:delete', () => {
  const parses = (cmd: unknown) => aliasDeleteCommandSchema.safeParse(cmd).success
  const remove = (name: string) => ({ type: 'alias:delete', name })

  it('이름 64자를 통과시킨다', () => {
    expect(parses(remove('a'.repeat(64)))).toBe(true)
  })

  it('이름 65자를 거부한다', () => {
    expect(parses(remove('a'.repeat(65)))).toBe(false)
  })

  it('빈 이름을 거부한다', () => {
    expect(parses(remove(''))).toBe(false)
  })

  // 규칙보다 먼저 저장된 줄임말을 지울 수 있어야 한다(stored-name-rule-gaps 스펙 §3.2).
  it.each([
    ['가운데 ZWJ', 'a\u200Db'],
    ['금지 문자 한 글자', '\u2800'],
    ['금지 문자가 든 64자', `${'a'.repeat(63)}\u200B`],
  ])('이름 금지 문자를 받는다: %s', (_label, name) => {
    expect(parses(remove(name))).toBe(true)
  })

  it('금지 문자가 들어도 65자는 거부한다', () => {
    expect(parses(remove(`${'a'.repeat(64)}\u200B`))).toBe(false)
  })

  // 정의 금지 코드라도 삭제 요청은 통과시킨다 — 서버가 "없습니다"로 답한다.
  it("'~!'를 통과시킨다", () => {
    expect(parses(remove('~!'))).toBe(true)
  })

  it('id는 선택이다', () => {
    expect(parses({ ...remove('a'), id: 'c1' })).toBe(true)
  })
})
