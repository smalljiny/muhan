import { describe, expect, it } from 'vitest'
import {
  familyComposingEventSchema,
  familyListingEventSchema,
  familyNoticeEventSchema,
  familyResultEventSchema,
} from './familyEvents.js'
import { CHARACTER_NAME_MAX } from './payloads.js'

/** 패거리 이벤트 스키마(family-guild-membership 스펙 §3.6) — 갈래별 형태와 이름·금액·직업 범위를 본다. */

const composing = (body: object) => ({ type: 'family:composing', ...body })
const result = (body: object) => ({ type: 'family:result', result: body })
const notice = (body: object) => ({ type: 'family:notice', notice: body })
const listing = (body: object) => ({ type: 'family:listing', view: body })

const JOIN_ENTRY = { name: '낭인', boss: '철수', bossOnline: true }
const ONLINE = { kind: 'online', family: '낭인', status: 'member', people: [] }
const WHOIS = { kind: 'whois', name: '영희', family: '낭인', status: 'applicant' }

const joinWith = (over: object) =>
  composing({ step: 'join', families: [{ ...JOIN_ENTRY, ...over }] })
const rosterWith = (over: object) =>
  listing({ kind: 'roster', family: '낭인', members: [{ name: '영희', class: 4, ...over }] })

describe.each([
  {
    schema: familyComposingEventSchema,
    valid: [
      composing({ step: 'leave' }),
      composing({ step: 'join', families: [] }),
      joinWith({}),
      joinWith({ boss: null, bossOnline: false }),
    ],
    invalid: [
      composing({ step: 'news' }),
      composing({ step: 'join' }),
      composing({ step: 'leave', families: [] }),
      joinWith({ extra: 1 }),
    ],
  },
  {
    schema: familyResultEventSchema,
    valid: [
      result({ kind: 'applied', family: '낭인' }),
      result({ kind: 'applicationCancelled' }),
      result({ kind: 'approved', name: '영희' }),
      result({ kind: 'left', gold: 0 }),
      result({ kind: 'expelled', name: '영희' }),
    ],
    invalid: [
      result({ kind: 'applicationCancelled', family: '낭인' }),
      result({ kind: 'left', gold: -1 }),
      result({ kind: 'left', gold: 1.5 }),
    ],
  },
  {
    schema: familyNoticeEventSchema,
    valid: [
      notice({ kind: 'applicationReceived', name: '영희' }),
      notice({ kind: 'joinApproved', gold: 0 }),
      notice({ kind: 'expelled' }),
    ],
    invalid: [
      notice({ kind: 'expelled', name: '영희' }),
      notice({ kind: 'joinApproved', gold: -1 }),
    ],
  },
  {
    schema: familyListingEventSchema,
    valid: [
      listing(ONLINE),
      listing({ ...ONLINE, status: 'applicant', people: [{ name: '영희', applicant: true }] }),
      listing(WHOIS),
      listing({ ...WHOIS, status: 'member' }),
      listing({ kind: 'roster', family: '낭인', members: [] }),
      rosterWith({ class: 0 }),
      rosterWith({ class: 12 }),
      listing({ kind: 'all', families: [] }),
      listing({ kind: 'all', families: [{ name: '낭인', boss: null }] }),
    ],
    invalid: [
      listing({ ...ONLINE, extra: 1 }),
      listing({ ...ONLINE, people: [{ name: '영희', applicant: true, extra: 1 }] }),
      listing({ ...WHOIS, status: 'boss' }),
      rosterWith({ class: -1 }),
      rosterWith({ class: 13 }),
      rosterWith({ extra: 1 }),
      listing({ kind: 'all', families: [{ name: '낭인', boss: null, extra: 1 }] }),
    ],
  },
])('$valid.0.type', ({ schema, valid, invalid }) => {
  it.each(valid)('받는다: %j', (event) => {
    expect(schema.parse(event)).toEqual(event)
  })

  it.each(invalid)('거부한다: %j', (event) => {
    expect(schema.safeParse(event).success).toBe(false)
  })

  it('상태 통지라 correlationId를 받지 않는다', () => {
    expect(schema.safeParse({ ...valid[0], correlationId: 'f1' }).success).toBe(false)
  })
})

describe('이름 규칙', () => {
  it.each([
    ['한도 40자', '가'.repeat(CHARACTER_NAME_MAX), true],
    ['41자', '가'.repeat(CHARACTER_NAME_MAX + 1), false],
    ['빈 이름', '', false],
    ['금지 문자', '영\u202e희', false],
  ])('캐릭터 이름 %s', (_name, name, expected) => {
    const event = result({ kind: 'approved', name })
    expect(familyResultEventSchema.safeParse(event).success).toBe(expected)
  })

  it.each([
    [familyComposingEventSchema, joinWith({ boss: '영\u202e희' })],
    [familyResultEventSchema, result({ kind: 'expelled', name: '영\u202e희' })],
    [familyNoticeEventSchema, notice({ kind: 'applicationReceived', name: '영\u202e희' })],
    [
      familyListingEventSchema,
      listing({ ...ONLINE, people: [{ name: '영\u202e희', applicant: true }] }),
    ],
    [familyListingEventSchema, listing({ ...WHOIS, name: '영\u202e희' })],
    [familyListingEventSchema, rosterWith({ name: '영\u202e희' })],
  ])('다른 이름 자리도 금지 문자를 거부한다 %#', (schema, event) => {
    expect(schema.safeParse(event).success).toBe(false)
  })

  it('패거리 이름은 패거리 이름 규칙을 따른다(공백 거부)', () => {
    const event = result({ kind: 'applied', family: '낭 인' })
    expect(familyResultEventSchema.safeParse(event).success).toBe(false)
  })
})
