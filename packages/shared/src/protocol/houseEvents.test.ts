import { describe, it, expect } from 'vitest'
import {
  HOUSE_EVENT_SCHEMAS,
  HOUSE_INVITES_MAX,
  houseInviteChangedEventSchema,
  houseInviteListEventSchema,
} from './houseEvents.js'
import { CHARACTER_NAME_MAX } from './payloads.js'

/** 초대 명단 이벤트 스키마(private-house-invite 스펙 §3.4). */

const list = (names: unknown, over: object = {}) => ({ type: 'house:inviteList', names, ...over })
const changed = (over: object = {}) => ({
  type: 'house:inviteChanged',
  name: '가람',
  change: 'added',
  ...over,
})
const names = (count: number) => Array.from({ length: count }, (_, i) => `손님${i}`)

const BAD_NAMES: readonly [string, unknown][] = [
  ['빈 이름', ''],
  ['상한 + 1', '가'.repeat(CHARACTER_NAME_MAX + 1)],
  ['양방향 서식 문자', '가\u202e람'],
  ['ZWJ', '가\u200d람'],
  ['줄바꿈', '가\n람'],
  ['null', null],
]

describe('house:inviteList', () => {
  it('명단 상한은 열 명이다', () => {
    expect(HOUSE_INVITES_MAX).toBe(10)
  })

  it.each([1, 10])('%i명을 순서 그대로 받는다', (count) => {
    const event = list(names(count))
    expect(houseInviteListEventSchema.parse(event)).toEqual(event)
  })

  it.each([0, 11])('%i명을 거부한다', (count) => {
    expect(houseInviteListEventSchema.safeParse(list(names(count))).success).toBe(false)
  })

  it.each(BAD_NAMES)('명단의 이름을 거부한다: %s', (_name, value) => {
    expect(houseInviteListEventSchema.safeParse(list(['나래', value])).success).toBe(false)
  })

  it.each([{ correlationId: 'h1' }, { houseId: 1 }])('여분 키 %o를 거부한다', (over) => {
    expect(houseInviteListEventSchema.safeParse(list(['가람'], over)).success).toBe(false)
  })
})

describe('house:inviteChanged', () => {
  it.each(['first', 'added', 'removed'])('%s를 받는다', (change) => {
    const event = changed({ change })
    expect(houseInviteChangedEventSchema.parse(event)).toEqual(event)
  })

  it.each(BAD_NAMES)('이름을 거부한다: %s', (_name, value) => {
    expect(houseInviteChangedEventSchema.safeParse(changed({ name: value })).success).toBe(false)
  })

  it.each([
    ['모르는 change', { change: 'full' }],
    ['change 없음', { change: undefined }],
    ['correlationId', { correlationId: 'h1' }],
  ])('거부한다: %s', (_name, over) => {
    expect(houseInviteChangedEventSchema.safeParse(changed(over)).success).toBe(false)
  })
})

describe('HOUSE_EVENT_SCHEMAS', () => {
  it('명단과 변경 이벤트를 묶는다', () => {
    expect(HOUSE_EVENT_SCHEMAS).toEqual([houseInviteListEventSchema, houseInviteChangedEventSchema])
  })
})
