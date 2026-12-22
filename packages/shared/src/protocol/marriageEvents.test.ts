import { describe, it, expect } from 'vitest'
import {
  MARRIAGE_EVENT_SCHEMAS,
  marriageNameSchema,
  marriageNoticeEventSchema,
  marriageResultEventSchema,
  marriageSaidEventSchema,
} from './marriageEvents.js'
import { CHARACTER_NAME_MAX, CHAT_TEXT_MAX } from './payloads.js'

/** 결혼 결과·통지·사랑말 이벤트 스키마(marriage-commands 스펙 §3.5). */

const NAMED_RESULTS = ['proposed', 'accepted', 'divorced']
const BARE_RESULTS = ['proposalCancelled', 'divorceRequested', 'divorceCancelled', 'spouseGone']
const NOTICES = ['proposalReceived', 'proposalAccepted', 'divorceReceived', 'divorceAccepted']

const result = (body: object) => ({ type: 'marriage:result', result: body })
const notice = (body: object) => ({ type: 'marriage:notice', notice: body })
const said = (over: object = {}) => ({
  type: 'marriage:said',
  direction: 'sent',
  name: '가람',
  text: '사랑해',
  ...over,
})
const acceptsResult = (body: object) => marriageResultEventSchema.safeParse(result(body)).success
const acceptsNotice = (body: object) => marriageNoticeEventSchema.safeParse(notice(body)).success

describe('marriageNameSchema', () => {
  it.each(['가', '가'.repeat(CHARACTER_NAME_MAX)])('경계 길이 이름 %s을(를) 받는다', (name) => {
    expect(marriageNameSchema.parse(name)).toBe(name)
  })

  it.each([
    ['빈 이름', ''],
    ['상한 + 1', '가'.repeat(CHARACTER_NAME_MAX + 1)],
    ['양방향 서식 문자', '가\u202e람'],
    ['ZWJ', '가\u200d람'],
    ['줄바꿈', '가\n람'],
    ['null', null],
  ])('%s을(를) 거부한다', (_name, value) => {
    expect(marriageNameSchema.safeParse(value).success).toBe(false)
  })
})

describe('marriage:result', () => {
  it.each(NAMED_RESULTS)('%s는 이름을 싣는다', (kind) => {
    const event = result({ kind, name: '가람' })
    expect(marriageResultEventSchema.parse(event)).toEqual(event)
    expect(acceptsResult({ kind })).toBe(false)
    expect(acceptsResult({ kind, name: null })).toBe(false)
    expect(acceptsResult({ kind, name: '가\u202e람' })).toBe(false)
    expect(acceptsResult({ kind, name: '가람', extra: 1 })).toBe(false)
  })

  it.each(BARE_RESULTS)('%s는 이름을 싣지 않는다', (kind) => {
    const event = result({ kind })
    expect(marriageResultEventSchema.parse(event)).toEqual(event)
    expect(acceptsResult({ kind, name: '가람' })).toBe(false)
    expect(acceptsResult({ kind, extra: 1 })).toBe(false)
  })

  it('모르는 kind와 통지 kind를 거부한다', () => {
    expect(acceptsResult({ kind: 'unknown' })).toBe(false)
    expect(acceptsResult({ kind: 'proposalReceived', name: '가람' })).toBe(false)
  })

  it('correlationId를 거부한다', () => {
    const event = { ...result({ kind: 'spouseGone' }), correlationId: 'm1' }
    expect(marriageResultEventSchema.safeParse(event).success).toBe(false)
  })
})

describe('marriage:notice', () => {
  it.each(NOTICES)('%s는 이름을 싣는다', (kind) => {
    const event = notice({ kind, name: '가람' })
    expect(marriageNoticeEventSchema.parse(event)).toEqual(event)
    expect(acceptsNotice({ kind })).toBe(false)
    expect(acceptsNotice({ kind, name: null })).toBe(false)
    expect(acceptsNotice({ kind, name: '가\u202e람' })).toBe(false)
    expect(acceptsNotice({ kind, name: '가람', extra: 1 })).toBe(false)
  })

  it('모르는 kind와 결과 kind를 거부한다', () => {
    expect(acceptsNotice({ kind: 'unknown', name: '가람' })).toBe(false)
    expect(acceptsNotice({ kind: 'proposed', name: '가람' })).toBe(false)
  })

  it('correlationId를 거부한다', () => {
    const event = { ...notice({ kind: 'divorceReceived', name: '가람' }), correlationId: 'm1' }
    expect(marriageNoticeEventSchema.safeParse(event).success).toBe(false)
  })
})

describe('marriage:said', () => {
  it.each([
    ['보낸 말', {}],
    ['받은 말', { direction: 'received' }],
    ['가려진 이름', { direction: 'received', name: null }],
    ['상한 길이 본문', { text: 'a'.repeat(CHAT_TEXT_MAX) }],
  ])('%s을(를) 받는다', (_name, over) => {
    expect(marriageSaidEventSchema.parse(said(over))).toEqual(said(over))
  })

  it.each([
    ['모르는 방향', { direction: 'both' }],
    ['이름 없음', { name: undefined }],
    ['금지 문자가 든 이름', { name: '가\u202e람' }],
    ['빈 본문', { text: '' }],
    ['상한 + 1 본문', { text: 'a'.repeat(CHAT_TEXT_MAX + 1) }],
    ['금지 문자가 든 본문', { text: '사\u202e랑' }],
    ['줄바꿈이 든 본문', { text: '사\n랑' }],
    ['여분 키', { correlationId: 's1' }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(marriageSaidEventSchema.safeParse(said(over)).success).toBe(false)
  })
})

describe('MARRIAGE_EVENT_SCHEMAS', () => {
  it('세 스키마를 결과·통지·사랑말 순서로 묶는다', () => {
    expect(MARRIAGE_EVENT_SCHEMAS).toEqual([
      marriageResultEventSchema,
      marriageNoticeEventSchema,
      marriageSaidEventSchema,
    ])
  })
})
