import {
  GROUP_TEXT,
  type GroupNotice,
  type ServerEvent,
  type GroupMemberView,
} from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeGroupEvent } from './describeGroupEvent'

// 추종·그룹 이벤트 문구(follow-group-commands 스펙 §3.9). 이름을 `%M`으로 찍는 문구에는 `이름님`·`누군가`를,
// `%s`로 찍는 문구에는 이름만 넣는다. 목록 줄은 command4.c:846-855의 형식을 리터럴로 대조한다.

type Row = [label: string, event: ServerEvent, expected: string]

const ROWS: readonly Row[] = [
  [
    '새 대장을 따른다',
    { type: 'group:followed', previousLeader: null, leader: '철수' },
    GROUP_TEXT.nowFollowing('철수'),
  ],
  [
    '대장을 떠난다',
    { type: 'group:followed', previousLeader: '영희', leader: null },
    GROUP_TEXT.stoppedFollowing('영희'),
  ],
  [
    '대장을 바꾼다 — 떠난 문구가 먼저다',
    { type: 'group:followed', previousLeader: '영희', leader: '철수' },
    `${GROUP_TEXT.stoppedFollowing('영희')}\n${GROUP_TEXT.nowFollowing('철수')}`,
  ],
  [
    '인자 없는 내보내',
    { type: 'group:lost', role: 'leader', name: '철수' },
    GROUP_TEXT.quitFollowing('철수님'),
  ],
  [
    '가려진 대장을 떠난다',
    { type: 'group:lost', role: 'leader', name: null },
    GROUP_TEXT.quitFollowing('누군가'),
  ],
  [
    '따르는 사람을 내보낸다',
    { type: 'group:lost', role: 'follower', name: '철수' },
    GROUP_TEXT.expelledFollower('철수님'),
  ],
  [
    '가려진 따르는 사람을 내보낸다',
    { type: 'group:lost', role: 'follower', name: null },
    GROUP_TEXT.expelledFollower('누군가'),
  ],
  [
    '그룹말',
    { type: 'group:said', speakerCharacterId: 'c1', speakerName: '철수', text: '안녕' },
    GROUP_TEXT.gtalkSaid('철수님', '안녕'),
  ],
  [
    '가려진 화자의 그룹말 — 조사는 원문 그대로 이다',
    { type: 'group:said', speakerCharacterId: null, speakerName: null, text: '안녕' },
    '누군가이 그룹원들에게 "안녕"라고 말합니다.',
  ],
]

const NOTICE_ROWS: readonly [notice: GroupNotice, expected: string][] = [
  [{ kind: 'followStarted', name: '철수' }, GROUP_TEXT.followStarted('철수님')],
  [{ kind: 'followStarted', name: null }, GROUP_TEXT.followStarted('누군가')],
  [{ kind: 'followerSwitched', name: '철수' }, GROUP_TEXT.followerSwitched('철수님')],
  [{ kind: 'followerSwitched', name: null }, GROUP_TEXT.followerSwitched('누군가')],
  [{ kind: 'followerQuit', name: '철수' }, GROUP_TEXT.followerQuit('철수님')],
  [{ kind: 'followerQuit', name: null }, GROUP_TEXT.followerQuit('누군가')],
  [
    { kind: 'followObserved', follower: '철수', leader: '영희' },
    GROUP_TEXT.followObserved('철수님', '영희님'),
  ],
  [
    { kind: 'followObserved', follower: null, leader: '영희' },
    GROUP_TEXT.followObserved('누군가', '영희님'),
  ],
  [
    { kind: 'followObserved', follower: '철수', leader: null },
    GROUP_TEXT.followObserved('철수님', '누군가'),
  ],
  [{ kind: 'expelled', name: '철수' }, GROUP_TEXT.expelled('철수님')],
  [{ kind: 'expelled', name: null }, GROUP_TEXT.expelled('누군가')],
  [{ kind: 'leaderLeft', name: '철수' }, GROUP_TEXT.leaderLeft('철수')],
  [{ kind: 'followerLeft', name: '철수' }, GROUP_TEXT.followerLeft('철수')],
  [{ kind: 'refusing', name: '철수', leader: false }, GROUP_TEXT.refusingMember('철수')],
  [{ kind: 'refusing', name: '철수', leader: true }, GROUP_TEXT.refusingLeader('철수')],
]

const LEADER = { name: '철수', invisible: false, hp: 100, mp: 50 }

/** 대장 LEADER 아래 그룹원 한 명을 둔 목록의 그룹원 줄. */
function memberLine(member: GroupMemberView) {
  const event: ServerEvent = { type: 'group:members', leader: LEADER, members: [member] }
  return describeGroupEvent(event)?.split('\n')[2]
}

describe('describeGroupEvent', () => {
  it.each(ROWS)('%s', (_label, event, expected) => {
    expect(describeGroupEvent(event)).toBe(expected)
  })

  it.each(NOTICE_ROWS)('통지 %j', (notice, expected) => {
    expect(describeGroupEvent({ type: 'group:notice', notice })).toBe(expected)
  })

  it('그룹 목록은 머리 줄·대장 줄·그룹원 줄을 받은 순서대로 잇는다', () => {
    const event: ServerEvent = {
      type: 'group:members',
      leader: LEADER,
      members: [
        { name: '영희', invisible: true, hp: 7, mp: 0 },
        { name: 'Bob', invisible: false, hp: 1234, mp: 999 },
      ],
    }
    expect(describeGroupEvent(event)).toBe(
      [
        '그룹원:',
        '          철수님  체력: 100 도력:  50 (대장)',
        '       영희(*)님  체력:   7 도력:   0',
        '           Bob님  체력:1234 도력: 999',
      ].join('\n'),
    )
  })

  it.each([
    ['가려진 그룹원', { ...LEADER, name: null }, '          누군가  체력: 100 도력:  50'],
    [
      '가려졌으면 은신 표시도 없다',
      { ...LEADER, name: null, invisible: true },
      '          누군가  체력: 100 도력:  50',
    ],
    ['딱 14바이트', { ...LEADER, name: '가나다라마바' }, '  가나다라마바님  체력: 100 도력:  50'],
    [
      '14바이트를 넘어도 자르지 않는다',
      { ...LEADER, name: '가나다라마바사' },
      '  가나다라마바사님  체력: 100 도력:  50',
    ],
    [
      '네 자리를 넘는 수도 자르지 않는다',
      { ...LEADER, hp: 12345, mp: 23456 },
      '          철수님  체력:12345 도력:23456',
    ],
  ])('목록 줄: %s', (_label, member, expected) => {
    expect(memberLine(member)).toBe(expected)
  })

  it('다른 이벤트는 undefined다', () => {
    expect(describeGroupEvent({ type: 'mail:sent' })).toBeUndefined()
  })

  it('describeEvent가 위임한다', () => {
    const event: ServerEvent = { type: 'group:followed', previousLeader: null, leader: '철수' }
    expect(describeEvent(event)).toBe(GROUP_TEXT.nowFollowing('철수'))
  })
})
