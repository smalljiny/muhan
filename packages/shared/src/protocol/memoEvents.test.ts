import { describe, it, expect } from 'vitest'
import { memoViewSchema, serverEventSchema, type MemoView } from './index.js'
import { memoDeliveredEventSchema, memoWrittenEventSchema } from './memoEvents.js'

/**
 * 메모 이벤트(offline-memo-notes 스펙 §3.2). 둘 다 상태 이벤트라 strict이고 correlationId를
 * 받지 않는다. 전달은 읽기 한도 40건까지다.
 */

const memo = (over: Partial<MemoView> = {}): MemoView => ({
  sender: '철수',
  sentAt: 0,
  text: '안녕',
  ...over,
})
const delivered = (memos: unknown[]) => ({ type: 'memo:delivered', memos })
const parsesDelivered = (event: unknown) => memoDeliveredEventSchema.safeParse(event).success
const parsesView = (view: unknown) => memoViewSchema.safeParse(view).success

describe('memo:written', () => {
  it('상관 키를 거부한다', () => {
    const event = { type: 'memo:written', correlationId: 'cmd-1' }
    expect(memoWrittenEventSchema.safeParse(event).success).toBe(false)
  })
})

describe('memo:delivered', () => {
  it.each([
    [0, false],
    [1, true],
    [40, true],
    [41, false],
  ])('메모 %i건 → %s', (count, expected) => {
    expect(parsesDelivered(delivered(Array.from({ length: count }, () => memo())))).toBe(expected)
  })

  it('상관 키를 거부한다', () => {
    expect(parsesDelivered({ ...delivered([memo()]), correlationId: 'cmd-1' })).toBe(false)
  })
})

describe('serverEventSchema 등록', () => {
  it.each([[{ type: 'memo:written' }], [delivered([memo()])]])('%o를 받는다', (event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})

describe('memoViewSchema', () => {
  it.each([
    ['sender 빈 문자열', { sender: '' }, false],
    ['sender 64자', { sender: '가'.repeat(64) }, true],
    ['sender 65자', { sender: '가'.repeat(65) }, false],
    ['sender 금지 문자', { sender: '철\u202e수' }, false],
    ['text 빈 문자열', { text: '' }, true],
    ['text 80바이트', { text: '가'.repeat(40) }, true],
    ['text 81바이트', { text: 'a'.repeat(81) }, false],
    ['text 금지 문자', { text: '안\n녕' }, false],
    ['sentAt 음수', { sentAt: -1 }, false],
    ['sentAt 소수', { sentAt: 0.5 }, false],
  ])('%s', (_name, over, expected) => {
    expect(parsesView(memo(over))).toBe(expected)
  })

  it('모르는 키를 거부한다', () => {
    expect(parsesView({ ...memo(), recipient: '영희' })).toBe(false)
  })
})
