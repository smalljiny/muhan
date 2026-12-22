import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import {
  CHAT_TEXT_MAX,
  FAMILY_NEWS_LINE_MAX_BYTES,
  FAMILY_NEWS_MAX_LINES,
  FAMILY_NEWS_WRITE_MAX_LINES,
  familyComposingEventSchema,
  familyNewsCommandSchema,
  familyNewsShownEventSchema,
  familyNewsWriteCommandSchema,
  familyResultEventSchema,
  familySaidEventSchema,
  familySayCommandSchema,
} from '../index.js'

/**
 * 패거리말·패거리공지 와이어(family-talk-news 스펙 §3.4). 형식만 본다. 소속·침묵·두목 판정과 전체 줄 수
 * 상한은 서버 몫이다.
 */

const say = (over: object) => ({ type: 'family:say', text: '안녕', ...over })
const news = (over: object) => ({ type: 'family:news', action: 'read', ...over })
const newsWrite = (over: object) => ({ type: 'family:newsWrite', lines: ['모여라'], ...over })
const said = (over: object) => ({
  type: 'family:said',
  speakerCharacterId: 'c1',
  speakerName: '가람',
  text: '안녕',
  ...over,
})
const newsShown = (over: object) => ({ type: 'family:newsShown', lines: ['모여라'], ...over })
const composing = (over: object) => ({ type: 'family:composing', step: 'news', ...over })
const result = (kind: string, over: object = {}) => ({
  type: 'family:result',
  result: { kind, ...over },
})

const linesOf = (count: number): string[] => Array.from({ length: count }, () => '가')
// 한글은 EUC-KR 2바이트다. UTF-16 길이로는 둘 다 79보다 짧아 바이트 폭 판정만 가른다.
const BYTES_79 = `${'가'.repeat(39)}a`
const BYTES_80 = '가'.repeat(40)

it('공지 상한이 스펙 §3.3과 같다', () => {
  expect(FAMILY_NEWS_LINE_MAX_BYTES).toBe(79)
  expect(FAMILY_NEWS_WRITE_MAX_LINES).toBe(40)
  expect(FAMILY_NEWS_MAX_LINES).toBe(100)
})

type Row = readonly [name: string, message: object]

describe.each<{ name: string; schema: z.ZodType; valid: Row[]; invalid: Row[] }>([
  {
    name: 'family:say',
    schema: familySayCommandSchema,
    valid: [
      ['본문', say({})],
      // W1·W2가 빈 말(W3)보다 먼저라 서버가 판정한다.
      ['빈 본문', say({ text: '' })],
      ['상한 길이', say({ text: '가'.repeat(CHAT_TEXT_MAX) })],
      ['id', say({ id: 'f1' })],
    ],
    invalid: [
      ['상한 + 1', say({ text: '가'.repeat(CHAT_TEXT_MAX + 1) })],
      ['본문 없음', { type: 'family:say' }],
      ['여분 키', say({ extra: 1 })],
    ],
  },
  {
    name: 'family:news',
    schema: familyNewsCommandSchema,
    valid: [
      ['read', news({ action: 'read' })],
      ['write', news({ action: 'write' })],
      ['delete', news({ action: 'delete' })],
      // N1이 잘못된 옵션(N5)보다 먼저라 서버가 판정한다.
      ['invalid', news({ action: 'invalid' })],
      ['id', news({ id: 'f1' })],
    ],
    invalid: [
      ['모르는 action', news({ action: 'append' })],
      ['빈 action', news({ action: '' })],
      ['action 없음', { type: 'family:news' }],
      ['여분 키', news({ extra: 1 })],
    ],
  },
  {
    name: 'family:newsWrite',
    schema: familyNewsWriteCommandSchema,
    valid: [
      ['0줄', newsWrite({ lines: [] })],
      ['40줄', newsWrite({ lines: linesOf(40) })],
      ['빈 줄', newsWrite({ lines: ['', '  앞 공백', ''] })],
      ['79바이트', newsWrite({ lines: [BYTES_79] })],
      ['id', newsWrite({ id: 'f1' })],
    ],
    invalid: [
      ['41줄', newsWrite({ lines: linesOf(41) })],
      ['80바이트', newsWrite({ lines: [BYTES_80] })],
      ['80글자', newsWrite({ lines: ['a'.repeat(80)] })],
      ['제어문자', newsWrite({ lines: ['가\n나'] })],
      ['방향 제어 문자', newsWrite({ lines: ['가\u202e나'] })],
      ['여분 키', newsWrite({ extra: 1 })],
    ],
  },
  {
    name: 'family:said',
    schema: familySaidEventSchema,
    valid: [
      ['본문', said({})],
      ['상한 길이', said({ text: '가'.repeat(CHAT_TEXT_MAX) })],
    ],
    invalid: [
      ['빈 본문', said({ text: '' })],
      ['상한 + 1', said({ text: '가'.repeat(CHAT_TEXT_MAX + 1) })],
      ['본문 금지 문자', said({ text: '안\u202e녕' })],
      ['빈 화자 id', said({ speakerCharacterId: '' })],
      // 원본이 이름을 %s로 찍어 투명한 화자도 가리지 않는다.
      ['가려진 화자 id', said({ speakerCharacterId: null })],
      ['가려진 이름', said({ speakerName: null })],
      ['빈 이름', said({ speakerName: '' })],
      ['이름 금지 문자', said({ speakerName: '가\u202e람' })],
      ['여분 키', said({ extra: 1 })],
      ['correlationId', said({ correlationId: 'f1' })],
    ],
  },
  {
    name: 'family:newsShown',
    schema: familyNewsShownEventSchema,
    valid: [
      ['1줄', newsShown({ lines: linesOf(1) })],
      ['100줄', newsShown({ lines: linesOf(100) })],
      ['빈 줄', newsShown({ lines: [''] })],
      ['79바이트', newsShown({ lines: [BYTES_79] })],
    ],
    invalid: [
      ['0줄', newsShown({ lines: [] })],
      ['101줄', newsShown({ lines: linesOf(101) })],
      ['80바이트', newsShown({ lines: [BYTES_80] })],
      ['제어문자', newsShown({ lines: ['가\n나'] })],
      ['여분 키', newsShown({ extra: 1 })],
      ['correlationId', newsShown({ correlationId: 'f1' })],
    ],
  },
  {
    name: 'family:composing news',
    schema: familyComposingEventSchema,
    valid: [['news 단계', composing({})]],
    invalid: [
      ['여분 키', composing({ extra: 1 })],
      ['가입 목록', composing({ families: [] })],
    ],
  },
  {
    name: 'family:result 공지',
    schema: familyResultEventSchema,
    valid: [
      ['newsWritten', result('newsWritten')],
      ['newsDeleted', result('newsDeleted')],
    ],
    invalid: [
      ['newsWritten 여분 키', result('newsWritten', { lines: 1 })],
      ['newsDeleted 여분 키', result('newsDeleted', { name: '가람' })],
    ],
  },
])('$name', ({ schema, valid, invalid }) => {
  it.each(valid)('받는다: %s', (_name, message) => {
    expect(schema.parse(message)).toEqual(message)
  })

  it.each(invalid)('거부한다: %s', (_name, message) => {
    expect(schema.safeParse(message).success).toBe(false)
  })
})
