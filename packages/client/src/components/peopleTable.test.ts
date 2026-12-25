import type { GroupMemberView } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import type { GroupMembersEvent } from './logTable'
import { peopleTable } from './peopleTable'

// 그룹원 표의 글(group-family-log-tables 스펙 §3.1). 그리기는 GameLog.group.test.tsx가 본다.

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
