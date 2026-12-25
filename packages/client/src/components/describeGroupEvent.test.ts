import { GROUP_TEXT, type GroupNotice, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import { describeEvent } from './describeEvent'
import { describeGroupEvent } from './describeGroupEvent'

// 추종·그룹 이벤트 문구(follow-group-commands 스펙 §3.9). 이름을 `%M`으로 찍는 문구에는 `이름님`·`누군가`를,
// `%s`로 찍는 문구에는 이름만 넣는다. 그룹원 목록의 글은 peopleTable.test.ts가 본다.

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
    '가려진 화자의 그룹말 — 조사는 가다',
    { type: 'group:said', speakerCharacterId: null, speakerName: null, text: '안녕' },
    '누군가가 그룹원들에게 "안녕"라고 말합니다.',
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

describe('describeGroupEvent', () => {
  it.each(ROWS)('%s', (_label, event, expected) => {
    expect(describeGroupEvent(event)).toBe(expected)
  })

  it.each(NOTICE_ROWS)('통지 %j', (notice, expected) => {
    expect(describeGroupEvent({ type: 'group:notice', notice })).toBe(expected)
  })

  it('그룹원 목록은 표로 그리므로 줄이 없다', () => {
    expect(describeGroupEvent(SERVER_EVENT_SAMPLES['group:members'])).toBeNull()
  })

  it('다른 이벤트는 undefined다', () => {
    expect(describeGroupEvent({ type: 'mail:sent' })).toBeUndefined()
  })

  it('describeEvent가 위임한다', () => {
    const event: ServerEvent = { type: 'group:followed', previousLeader: null, leader: '철수' }
    expect(describeEvent(event)).toBe(GROUP_TEXT.nowFollowing('철수'))
  })
})
