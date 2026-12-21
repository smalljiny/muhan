import { describe, it, expect } from 'vitest'
import {
  boardListingEventSchema,
  boardComposingEventSchema,
  boardPostedEventSchema,
  boardArticleEventSchema,
  boardDeletedEventSchema,
  boardObservedEventSchema,
  type BoardEntryView,
} from '../index.js'

/**
 * 게시판 이벤트(room-bulletin-boards 스펙 §3.2·D10·OQ4). 모두 상태 이벤트라 strict이고
 * correlationId를 받지 않는다. 목록은 최대 100행, 글은 0~100줄이다. 송출 정규화(계획 공통 지침)로
 * 이름·제목이 비어도 통과하도록 author·title은 0자·0바이트를 허용한다.
 */

const HANGUL = '가'

const entry = (over: Partial<BoardEntryView> = {}): BoardEntryView => ({
  number: 2,
  author: '철수',
  postedAt: 0,
  lineCount: 1,
  readnum: 0,
  title: '제목',
  ...over,
})
const listing = (entries: unknown[]) => ({ type: 'board:listing', entries })
const parsesListing = (event: unknown) => boardListingEventSchema.safeParse(event).success
const article = (over: Record<string, unknown> = {}) => ({
  type: 'board:article',
  ...entry(),
  lines: ['본문'],
  ...over,
})
const parsesArticle = (event: unknown) => boardArticleEventSchema.safeParse(event).success

describe('board:listing', () => {
  it.each([
    ['0행', []],
    ['1행', [entry()]],
    ['100행', Array.from({ length: 100 }, (_, i) => entry({ number: i + 2 }))],
  ])('%s을 통과시킨다', (_name, entries) => {
    expect(parsesListing(listing(entries))).toBe(true)
  })

  it('101행을 거부한다', () => {
    expect(parsesListing(listing(Array.from({ length: 101 }, () => entry())))).toBe(false)
  })

  it.each([
    ['number 1', entry({ number: 1 })],
    ['number 999999', entry({ number: 999999 })],
    ['author 빈 문자열(송출 정규화로 비움)', entry({ author: '' })],
    ['author 40자', entry({ author: 'a'.repeat(40) })],
    ['postedAt 큰 epoch ms', entry({ postedAt: 1_800_000_000_000 })],
    ['lineCount 0', entry({ lineCount: 0 })],
    ['lineCount 100', entry({ lineCount: 100 })],
    ['readnum 음수(삭제됨)', entry({ readnum: -3 })],
    ['title 0바이트', entry({ title: '' })],
    ['title 한글 20자(40바이트)', entry({ title: HANGUL.repeat(20) })],
    ['title 앞뒤 공백', entry({ title: ' 제목 ' })],
  ])('행 %s를 통과시킨다', (_name, row) => {
    expect(parsesListing(listing([row]))).toBe(true)
  })

  it.each([
    ['number 0', entry({ number: 0 })],
    ['number 1000000', entry({ number: 1000000 })],
    ['number 실수', entry({ number: 2.5 })],
    ['author 41자', entry({ author: 'a'.repeat(41) })],
    ['author ZWJ(이름 금지)', entry({ author: 'a\u200Db' })],
    ['author 벨 제어문자', entry({ author: 'a\u0007' })],
    ['postedAt 음수', entry({ postedAt: -1 })],
    ['postedAt 실수', entry({ postedAt: 1.5 })],
    ['lineCount -1', entry({ lineCount: -1 })],
    ['lineCount 101', entry({ lineCount: 101 })],
    ['readnum 실수', entry({ readnum: 0.5 })],
    ['title 41바이트', entry({ title: HANGUL.repeat(20) + 'a' })],
    ['title 금지 문자', entry({ title: '제\u0007목' })],
    ['행의 모르는 키', { ...entry(), lines: [] }],
  ])('행 %s를 거부한다', (_name, row) => {
    expect(parsesListing(listing([row]))).toBe(false)
  })

  it('entries 누락을 거부한다', () => {
    expect(parsesListing({ type: 'board:listing' })).toBe(false)
  })
})

describe('board:article', () => {
  it.each([
    ['기본', article()],
    ['lines 0줄', article({ lines: [] })],
    ['lines 100줄', article({ lines: Array.from({ length: 100 }, () => '') })],
    ['255바이트 줄', article({ lines: ['a'.repeat(255)] })],
    ['readnum 음수', article({ readnum: -1 })],
    ['title 0바이트', article({ title: '' })],
    ['author 빈 문자열', article({ author: '' })],
  ])('%s를 통과시킨다', (_name, event) => {
    expect(parsesArticle(event)).toBe(true)
  })

  it.each([
    ['lines 101줄', article({ lines: Array.from({ length: 101 }, () => '') })],
    ['256바이트 줄', article({ lines: [HANGUL.repeat(128)] })],
    ['줄 금지 문자', article({ lines: ['a\u2028b'] })],
    ['lines 누락', { ...article(), lines: undefined }],
    ['number 0', article({ number: 0 })],
    ['author ZWJ', article({ author: 'a\u200Db' })],
    ['title 41바이트', article({ title: 'a'.repeat(41) })],
    ['postedAt 음수', article({ postedAt: -1 })],
    ['lineCount 101', article({ lineCount: 101 })],
    ['모르는 키', article({ extra: 1 })],
  ])('%s를 거부한다', (_name, event) => {
    expect(parsesArticle(event)).toBe(false)
  })
})

describe('board:deleted', () => {
  const parses = (event: unknown) => boardDeletedEventSchema.safeParse(event).success

  it.each([[true], [false]])('restored %s를 통과시킨다', (restored) => {
    expect(parses({ type: 'board:deleted', restored })).toBe(true)
  })

  it('restored 누락·문자열을 거부한다', () => {
    expect(parses({ type: 'board:deleted' })).toBe(false)
    expect(parses({ type: 'board:deleted', restored: 'yes' })).toBe(false)
  })
})

describe('board:observed', () => {
  const parses = (event: unknown) => boardObservedEventSchema.safeParse(event).success
  const observed = (actor: string, action: string) => ({ type: 'board:observed', actor, action })

  it.each([['list'], ['write'], ['read']])('action %s를 통과시킨다', (action) => {
    expect(parses(observed('철수', action))).toBe(true)
  })

  it('actor 1자·40자를 통과시킨다', () => {
    expect(parses(observed('철', 'list'))).toBe(true)
    expect(parses(observed('a'.repeat(40), 'list'))).toBe(true)
  })

  it.each([
    ['action delete', observed('철수', 'delete')],
    ['actor 빈 문자열', observed('', 'list')],
    ['actor 41자', observed('a'.repeat(41), 'list')],
    ['actor ZWJ(이름 금지)', observed('a\u200Db', 'read')],
    ['actor 벨 제어문자', observed('a\u0007', 'write')],
    ['action 누락', { type: 'board:observed', actor: '철수' }],
  ])('%s를 거부한다', (_name, event) => {
    expect(parses(event)).toBe(false)
  })
})

describe.each([
  ['board:composing', boardComposingEventSchema],
  ['board:posted', boardPostedEventSchema],
] as const)('%s', (type, schema) => {
  it('type만 있으면 통과시킨다', () => {
    expect(schema.safeParse({ type }).success).toBe(true)
  })

  it('모르는 키를 거부한다', () => {
    expect(schema.safeParse({ type, extra: 1 }).success).toBe(false)
  })
})

describe('상태 이벤트는 correlationId를 거부한다', () => {
  it.each([
    ['board:listing', boardListingEventSchema, listing([entry()])],
    ['board:composing', boardComposingEventSchema, { type: 'board:composing' }],
    ['board:posted', boardPostedEventSchema, { type: 'board:posted' }],
    ['board:article', boardArticleEventSchema, article()],
    ['board:deleted', boardDeletedEventSchema, { type: 'board:deleted', restored: false }],
    [
      'board:observed',
      boardObservedEventSchema,
      { type: 'board:observed', actor: '철수', action: 'read' },
    ],
  ] as const)('%s', (_type, schema, event) => {
    expect(schema.safeParse(event).success).toBe(true)
    expect(schema.safeParse({ ...event, correlationId: 'c1' }).success).toBe(false)
  })
})
