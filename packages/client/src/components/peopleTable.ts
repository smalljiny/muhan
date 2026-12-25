// 사람이나 패거리의 목록을 읽기만 하는 표에 적을 글을 정하는 순수 함수(group-family-log-tables 스펙 §3.1).
// 줄마다 칸의 수가 같다. 적을 것이 없는 칸은 빈 글이고, 접거나 줄을 맞추는 일은 그리는 쪽이 맡는다.
import {
  classLabel,
  FAMILY_DISSOLVED_BOSS,
  FAMILY_TEXT,
  type FamilyJoinEntry,
  type GroupMemberView,
} from 'shared/protocol'

import { familyOnlineHeader } from './describeFamilyEvent'
import { groupDisplayName } from './describeGroupEvent'
import {
  numberText,
  type FamilyTableListingEvent,
  type GroupMembersEvent,
  type PeopleTableEvent,
} from './logTable'

interface PeopleTableRow {
  readonly name: string
  /** 이름 뒤의 칸. */
  readonly cells: readonly string[]
}

interface PeopleTable {
  readonly title: string
  readonly note: string
  readonly rows: readonly PeopleTableRow[]
  /** 목록 아래에 한 줄씩 쓸 글. */
  readonly footer: readonly string[]
}

/** 투명 표시 `(*)`는 이름과 `님` 사이에 온다. 가려진 사람에게는 붙이지 않는다. */
function groupRow({ name, invisible, hp, mp }: GroupMemberView, role: string): PeopleTableRow {
  return {
    name: groupDisplayName(name !== null && invisible ? `${name}(*)` : name),
    cells: [role, `체력 ${numberText(hp)}`, `도력 ${numberText(mp)}`],
  }
}

/** 대장이 첫 줄이고 나머지는 받은 순서다. */
function groupTable({ leader, members }: GroupMembersEvent): PeopleTable {
  const rows = [groupRow(leader, '대장'), ...members.map((member) => groupRow(member, ''))]
  return { title: '그룹', note: `${numberText(rows.length)}명`, rows, footer: [] }
}

/** 두목이 null이면 해체한 패거리다. */
function familyRow({ name, boss }: Pick<FamilyJoinEntry, 'name' | 'boss'>): PeopleTableRow {
  return { name, cells: [boss === null ? FAMILY_DISSOLVED_BOSS : `두목 ${boss}`] }
}

function listingTable({ view }: FamilyTableListingEvent): PeopleTable {
  switch (view.kind) {
    case 'online':
      return {
        title: familyOnlineHeader(view),
        note: `이용중 ${numberText(view.people.length)}명`,
        rows: view.people.map(({ name, applicant }) => ({
          name,
          cells: [applicant ? '신청중' : ''],
        })),
        footer: [],
      }
    case 'roster':
      return {
        title: FAMILY_TEXT.rosterHeader(view.family),
        note: `${numberText(view.members.length)}명`,
        rows: view.members.map((member) => ({
          name: member.name,
          cells: [classLabel(member.class)],
        })),
        footer: [],
      }
    case 'all':
      return {
        title: '모든 패거리',
        note: `${numberText(view.families.length)}개`,
        rows: view.families.map(familyRow),
        footer: [],
      }
  }
}

/** 그룹원, 패거리 목록, 가입 목록의 표. */
export function peopleTable(event: PeopleTableEvent): PeopleTable {
  switch (event.type) {
    case 'group:members':
      return groupTable(event)
    case 'family:listing':
      return listingTable(event)
    case 'family:composing':
      return {
        title: '가입할 수 있는 패거리',
        note: `${numberText(event.families.length)}개`,
        rows: event.families.map(familyRow),
        footer: [FAMILY_TEXT.joinAskWhich, FAMILY_TEXT.joinAskName],
      }
  }
}
