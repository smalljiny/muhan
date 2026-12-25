import { CLASS_LABELS, type GroupMemberView } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import type { FamilyJoinEvent, FamilyTableListingEvent, GroupMembersEvent } from './logTable'
import { peopleTable } from './peopleTable'

// 그룹과 패거리의 표에 적을 글(group-family-log-tables 스펙 §3.1). 그리기는 GameLog.group.test.tsx와
// GameLog.family.test.tsx가 본다.

const person = (
  name: string | null,
  overrides: Partial<GroupMemberView> = {},
): GroupMemberView => ({
  name,
  invisible: false,
  hp: 100,
  mp: 50,
  ...overrides,
})
const LEADER = person('철수')
const group = (...members: GroupMemberView[]): GroupMembersEvent => ({
  type: 'group:members',
  leader: LEADER,
  members,
})

/** 대장 아래 그룹원 한 명을 둔 표의 그룹원 줄. */
const memberRow = (member: GroupMemberView) => peopleTable(group(member)).rows[1]

describe('peopleTable 그룹', () => {
  it('대장이 첫 줄이고 나머지는 받은 순서다', () => {
    expect(peopleTable(group(person('하나', { hp: 7, mp: 0 }), person('가람')))).toEqual({
      title: '그룹',
      note: '3명',
      footer: [],
      rows: [
        { name: '철수님', cells: ['대장', '체력 100', '도력 50'] },
        { name: '하나님', cells: ['', '체력 7', '도력 0'] },
        { name: '가람님', cells: ['', '체력 100', '도력 50'] },
      ],
    })
  })

  it('혼자인 대장도 센다', () => {
    const { note, rows } = peopleTable(group())
    expect(note).toBe('1명')
    expect(rows).toHaveLength(1)
  })

  it('수에 세 자리마다 쉼표를 넣는다', () => {
    expect(memberRow(person('Bob', { hp: 1234, mp: 1234567 }))?.cells).toEqual([
      '',
      '체력 1,234',
      '도력 1,234,567',
    ])
    const crowd = Array.from({ length: 999 }, () => person('영희'))
    expect(peopleTable(group(...crowd)).note).toBe('1,000명')
  })

  it.each([
    ['투명', person('영희', { invisible: true }), '영희(*)님'],
    ['가려짐', person(null), '누군가'],
    ['투명이면서 가려짐', person(null, { invisible: true }), '누군가'],
    ['긴 이름', person('가'.repeat(40)), `${'가'.repeat(40)}님`],
  ])('이름: %s', (_label, member, expected) => {
    expect(memberRow(member)?.name).toBe(expected)
  })

  it('대장의 이름도 같은 규칙이다', () => {
    const leader = person('철수', { invisible: true })
    expect(peopleTable({ ...group(), leader }).rows[0]?.name).toBe('철수(*)님')
    expect(peopleTable({ ...group(), leader: person(null) }).rows[0]).toMatchObject({
      name: '누군가',
      cells: ['대장', '체력 100', '도력 50'],
    })
  })
})

const listing = (view: FamilyTableListingEvent['view']): FamilyTableListingEvent => ({
  type: 'family:listing',
  view,
})

describe('peopleTable 패거리누구', () => {
  const PEOPLE = [
    { name: '철수', applicant: false },
    { name: 'Bob', applicant: true },
  ]

  it.each([
    ['member', '당신은 [낭인] 패거리에 소속되어 있습니다.'],
    ['applicant', '당신은 [낭인] 패거리에 가입을 신청중입니다.'],
  ] as const)('%s의 제목은 원본의 머리줄이고 신청자에게 `신청중`이 붙는다', (status, title) => {
    const event = listing({ kind: 'online', family: '낭인', status, people: PEOPLE })
    expect(peopleTable(event)).toEqual({
      title,
      note: '이용중 2명',
      rows: [
        { name: '철수', cells: [''] },
        { name: 'Bob', cells: ['신청중'] },
      ],
      footer: [],
    })
  })
})

describe('peopleTable 패거리원', () => {
  it('이름과 자르지 않은 직업을 받은 순서로 쓴다', () => {
    const members = CLASS_LABELS.map((_label, index) => ({ name: `이름${index}`, class: index }))
    const { title, note, rows, footer } = peopleTable(
      listing({ kind: 'roster', family: '낭인', members }),
    )
    expect(title).toBe('당신은 [낭인] 패거리에 가입되어 있습니다.')
    expect(note).toBe('13명')
    expect(footer).toEqual([])
    // 불제자, 도술사처럼 네 바이트보다 긴 이름도 그대로다.
    expect(rows[3]).toEqual({ name: '이름3', cells: ['불제자'] })
    expect(rows.map(({ cells }) => cells)).toEqual(CLASS_LABELS.map((label) => [label]))
  })
})

const FAMILY_ROWS = [
  { name: '낭인', cells: ['두목 철수'] },
  { name: '가나다라마바사', cells: ['*해체*'] },
]

describe('peopleTable 모든패거리', () => {
  it('두목을 쓰고, 해체한 패거리는 `두목` 없이 표시만 쓰고 수에 센다', () => {
    const families = [
      { name: '낭인', boss: '철수' },
      { name: '가나다라마바사', boss: null },
    ]
    expect(peopleTable(listing({ kind: 'all', families }))).toEqual({
      title: '모든 패거리',
      note: '2개',
      rows: FAMILY_ROWS,
      footer: [],
    })
  })
})

describe('peopleTable 가입 목록', () => {
  it('모든패거리와 같은 줄 아래에 질문 두 줄이 있다', () => {
    const event: FamilyJoinEvent = {
      type: 'family:composing',
      step: 'join',
      families: [
        { name: '낭인', boss: '철수', bossOnline: false },
        { name: '가나다라마바사', boss: null, bossOnline: false },
      ],
    }
    expect(peopleTable(event)).toEqual({
      title: '가입할 수 있는 패거리',
      note: '2개',
      rows: FAMILY_ROWS,
      footer: ['당신은 어떤 패거리에 가입을 원하십니까? ', '패거리의 이름을 입력해 주십시요.  '],
    })
  })
})

it('패거리의 수에도 세 자리마다 쉼표를 넣는다', () => {
  const thousand = <T>(value: T): T[] => Array.from({ length: 1000 }, () => value)
  const people = thousand({ name: '철수', applicant: false })
  const members = thousand({ name: '철수', class: 4 })
  const families = thousand({ name: '낭인', boss: '철수', bossOnline: true })
  const online = { kind: 'online', family: '낭인', status: 'member' } as const
  expect([
    peopleTable(listing({ ...online, people })).note,
    peopleTable(listing({ kind: 'roster', family: '낭인', members })).note,
    peopleTable(listing({ kind: 'all', families })).note,
    peopleTable({ type: 'family:composing', step: 'join', families }).note,
  ]).toEqual(['이용중 1,000명', '1,000명', '1,000개', '1,000개'])
})
