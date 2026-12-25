// 사람의 목록을 읽기만 하는 표에 적을 글을 정하는 순수 함수(group-family-log-tables 스펙 §3.1).
// 줄마다 칸의 수가 같다. 적을 것이 없는 칸은 빈 글이고, 접거나 줄을 맞추는 일은 그리는 쪽이 맡는다.
import type { GroupMemberView } from 'shared/protocol'

import { groupDisplayName } from './describeGroupEvent'
import { numberText, type GroupMembersEvent } from './logTable'

interface PeopleTableRow {
  readonly name: string
  /** 이름 뒤의 칸. */
  readonly cells: readonly string[]
}

interface PeopleTable {
  readonly title: string
  readonly note: string
  readonly rows: readonly PeopleTableRow[]
}

/** 투명 표시 `(*)`는 이름과 `님` 사이에 온다. 가려진 사람에게는 붙이지 않는다. */
function groupRow({ name, invisible, hp, mp }: GroupMemberView, role: string): PeopleTableRow {
  return {
    name: groupDisplayName(name !== null && invisible ? `${name}(*)` : name),
    cells: [role, `체력 ${numberText(hp)}`, `도력 ${numberText(mp)}`],
  }
}

/** 그룹원의 표. 대장이 첫 줄이고 나머지는 받은 순서다. */
export function peopleTable({ leader, members }: GroupMembersEvent): PeopleTable {
  const rows = [groupRow(leader, '대장'), ...members.map((member) => groupRow(member, ''))]
  return { title: '그룹', note: `${numberText(rows.length)}명`, rows }
}
