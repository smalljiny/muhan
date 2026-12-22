import { describe, it, expect } from 'vitest'
import type { z } from 'zod'
import {
  groupFollowedEventSchema,
  groupLostEventSchema,
  groupMembersEventSchema,
  groupMemberViewSchema,
  groupNoticeEventSchema,
  groupSaidEventSchema,
} from './groupEvents.js'
import { CHARACTER_NAME_MAX, CHAT_TEXT_MAX } from './payloads.js'

/** 추종·그룹 이벤트 스키마(follow-group-commands 스펙 §3.4). null 이름은 수신자 시점 가림이다. */

const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success

const LEADER = { name: '가람', invisible: false, hp: 100, mp: 20 }
const MEMBER = { name: '나래', invisible: true, hp: 7, mp: 0 }
const FOLLOWED = { type: 'group:followed', previousLeader: '가람', leader: '나래' }
const LOST = { type: 'group:lost', role: 'leader', name: '가람' }
const MEMBERS = { type: 'group:members', leader: LEADER, members: [MEMBER] }
const SAID = { type: 'group:said', speakerCharacterId: 'c1', speakerName: '가람', text: '모여' }

// 이름 규칙(chatEvents.ts와 같은 판정)에 어긋나는 값.
const BAD_NAMES = ['', '가'.repeat(CHARACTER_NAME_MAX + 1), '가\n람', '가\u202E람', '가\u200D람', 1]

describe('이벤트 공통', () => {
  it.each([
    [groupFollowedEventSchema, FOLLOWED],
    [groupLostEventSchema, LOST],
    [groupMembersEventSchema, MEMBERS],
    [groupSaidEventSchema, SAID],
    [
      groupNoticeEventSchema,
      { type: 'group:notice', notice: { kind: 'leaderLeft', name: '가람' } },
    ],
  ] as const)('%# 정상 값을 그대로 받고 여분 키·correlationId를 거부한다', (schema, event) => {
    expect(schema.parse(event)).toEqual(event)
    expect(accepts(schema, { ...event, extra: 1 })).toBe(false)
    expect(accepts(schema, { ...event, correlationId: 'g1' })).toBe(false)
  })
})

describe('groupFollowedEventSchema', () => {
  it.each([
    ['새로 따르기', null, '나래', true],
    ['그만 따르기', '가람', null, true],
    ['바꿔 따르기', '가람', '나래', true],
    ['둘 다 null', null, null, false],
  ])('%s', (_name, previousLeader, leader, expected) => {
    const event = { type: 'group:followed', previousLeader, leader }
    expect(accepts(groupFollowedEventSchema, event)).toBe(expected)
  })

  it.each(BAD_NAMES)('이름 %j을 거부한다', (name) => {
    expect(accepts(groupFollowedEventSchema, { ...FOLLOWED, previousLeader: name })).toBe(false)
    expect(accepts(groupFollowedEventSchema, { ...FOLLOWED, leader: name })).toBe(false)
  })

  it('필드가 빠지면 거부한다', () => {
    expect(accepts(groupFollowedEventSchema, { type: 'group:followed', leader: '나래' })).toBe(
      false,
    )
  })
})

describe('groupLostEventSchema', () => {
  it.each(['leader', 'follower'])('role %s는 가려진 이름도 받는다', (role) => {
    expect(accepts(groupLostEventSchema, { ...LOST, role })).toBe(true)
    expect(accepts(groupLostEventSchema, { ...LOST, role, name: null })).toBe(true)
  })

  it('모르는 role과 잘못된 이름을 거부한다', () => {
    expect(accepts(groupLostEventSchema, { ...LOST, role: 'member' })).toBe(false)
    for (const name of BAD_NAMES) {
      expect(accepts(groupLostEventSchema, { ...LOST, name })).toBe(false)
    }
  })
})

describe('groupMembersEventSchema', () => {
  it('그룹원 0명과 가려진 이름을 받는다', () => {
    expect(accepts(groupMembersEventSchema, { ...MEMBERS, members: [] })).toBe(true)
    expect(
      accepts(groupMembersEventSchema, { ...MEMBERS, leader: { ...LEADER, name: null } }),
    ).toBe(true)
  })

  it('대장이 없거나 그룹원 하나가 어긋나면 거부한다', () => {
    expect(accepts(groupMembersEventSchema, { ...MEMBERS, leader: null })).toBe(false)
    expect(
      accepts(groupMembersEventSchema, { ...MEMBERS, members: [MEMBER, { ...MEMBER, hp: 1.5 }] }),
    ).toBe(false)
  })

  it.each(['hp', 'mp'])('%s는 정수만 받는다', (key) => {
    expect(accepts(groupMemberViewSchema, { ...LEADER, [key]: 0 })).toBe(true)
    expect(accepts(groupMemberViewSchema, { ...LEADER, [key]: -3 })).toBe(true)
    expect(accepts(groupMemberViewSchema, { ...LEADER, [key]: 1.5 })).toBe(false)
    expect(accepts(groupMemberViewSchema, { ...LEADER, [key]: '10' })).toBe(false)
  })

  it('GroupMemberView는 여분 키·누락 필드·잘못된 이름을 거부한다', () => {
    expect(accepts(groupMemberViewSchema, { ...LEADER, level: 3 })).toBe(false)
    expect(accepts(groupMemberViewSchema, { name: '가람', hp: 1, mp: 1 })).toBe(false)
    for (const name of BAD_NAMES) {
      expect(accepts(groupMemberViewSchema, { ...LEADER, name })).toBe(false)
    }
  })
})

describe('groupSaidEventSchema', () => {
  it.each([
    ['둘 다 문자열', 'c1', '가람', true],
    ['둘 다 null(가림)', null, null, true],
    ['id만 null', null, '가람', false],
    ['이름만 null', 'c1', null, false],
    ['빈 id', '', '가람', false],
  ])('화자 %s', (_name, speakerCharacterId, speakerName, expected) => {
    expect(accepts(groupSaidEventSchema, { ...SAID, speakerCharacterId, speakerName })).toBe(
      expected,
    )
  })

  it.each([
    ['상한 길이', 'a'.repeat(CHAT_TEXT_MAX), true],
    ['상한 + 1', 'a'.repeat(CHAT_TEXT_MAX + 1), false],
    ['빈 본문', '', false],
    ['줄바꿈', '안\n녕', false],
    ['양방향 서식 문자', '안\u202E녕', false],
    ['ZWJ(본문에서는 허용)', '안\u200D녕', true],
  ])('본문 %s', (_name, text, expected) => {
    expect(accepts(groupSaidEventSchema, { ...SAID, text })).toBe(expected)
  })

  it('잘못된 화자 이름을 거부한다', () => {
    for (const speakerName of BAD_NAMES) {
      expect(accepts(groupSaidEventSchema, { ...SAID, speakerName })).toBe(false)
    }
  })
})

describe('groupNoticeEventSchema', () => {
  const acceptsNotice = (notice: unknown) =>
    accepts(groupNoticeEventSchema, { type: 'group:notice', notice })

  describe.each(['followStarted', 'followerSwitched', 'followerQuit', 'expelled'])('%s', (kind) => {
    it('이름 또는 가림(null)을 받는다', () => {
      expect(acceptsNotice({ kind, name: '가람' })).toBe(true)
      expect(acceptsNotice({ kind, name: null })).toBe(true)
    })

    it('이름 누락·잘못된 이름·여분 키를 거부한다', () => {
      expect(acceptsNotice({ kind })).toBe(false)
      expect(acceptsNotice({ kind, name: '가람', leader: true })).toBe(false)
      for (const name of BAD_NAMES) expect(acceptsNotice({ kind, name })).toBe(false)
    })
  })

  // 원본 %s 자리라 가리지 않는다.
  it.each(['leaderLeft', 'followerLeft'])('%s는 이름을 가리지 않는다', (kind) => {
    expect(acceptsNotice({ kind, name: '가람' })).toBe(true)
    expect(acceptsNotice({ kind, name: null })).toBe(false)
    expect(acceptsNotice({ kind, name: '가람', extra: 1 })).toBe(false)
    for (const name of BAD_NAMES) expect(acceptsNotice({ kind, name })).toBe(false)
  })

  it('followObserved는 두 이름을 따로 가린다', () => {
    const kind = 'followObserved'
    for (const follower of ['가람', null]) {
      for (const leader of ['나래', null]) {
        expect(acceptsNotice({ kind, follower, leader })).toBe(true)
      }
    }
    expect(acceptsNotice({ kind, follower: '가람' })).toBe(false)
    expect(acceptsNotice({ kind, follower: '가람', leader: '나래', name: '다솜' })).toBe(false)
    for (const name of BAD_NAMES) {
      expect(acceptsNotice({ kind, follower: name, leader: '나래' })).toBe(false)
      expect(acceptsNotice({ kind, follower: '가람', leader: name })).toBe(false)
    }
  })

  it('refusing은 대장 여부를 싣고 이름을 가리지 않는다', () => {
    const kind = 'refusing'
    expect(acceptsNotice({ kind, name: '가람', leader: true })).toBe(true)
    expect(acceptsNotice({ kind, name: '가람', leader: false })).toBe(true)
    expect(acceptsNotice({ kind, name: null, leader: true })).toBe(false)
    expect(acceptsNotice({ kind, name: '가람' })).toBe(false)
    expect(acceptsNotice({ kind, name: '가람', leader: true, extra: 1 })).toBe(false)
  })

  it('모르는 kind와 빈 notice를 거부한다', () => {
    expect(acceptsNotice({ kind: 'joined', name: '가람' })).toBe(false)
    expect(acceptsNotice(undefined)).toBe(false)
  })
})
