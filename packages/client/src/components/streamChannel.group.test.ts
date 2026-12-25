// 그룹말 채널 분류·필터 테스트(follow-group-commands 스펙 §3.9 채널).
import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import { filterEventStream, isSelfAuthored, streamChannelOf } from './streamChannel'

const SELF_ID = 'c1'
const OTHER_ID = 'c2'

const groupSaid = (speakerCharacterId: string | null): ServerEvent => ({
  type: 'group:said',
  speakerCharacterId,
  speakerName: speakerCharacterId === null ? null : '가람',
  text: '모여',
})

const GAME_EVENTS: readonly ServerEvent[] = [
  { type: 'group:followed', previousLeader: null, leader: '가람' },
  { type: 'group:lost', role: 'leader', name: null },
  {
    type: 'group:members',
    leader: { name: '가람', invisible: false, hp: 10, mp: 5 },
    members: [],
  },
  { type: 'group:notice', notice: { kind: 'followStarted', name: '가람' } },
]

describe('streamChannelOf — 추종·그룹 이벤트', () => {
  it('classifies group:said as the group channel', () => {
    const event = groupSaid(OTHER_ID)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(streamChannelOf(event)).toBe('group')
  })

  it.each(GAME_EVENTS)('classifies $type as a game line', (event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(streamChannelOf(event)).toBe('game')
  })
})

describe('isSelfAuthored — group:said', () => {
  it.each([
    { name: '본인 그룹말', speaker: SELF_ID, self: SELF_ID, expected: true },
    { name: '타인 그룹말', speaker: OTHER_ID, self: SELF_ID, expected: false },
    { name: '가려진 화자', speaker: null, self: SELF_ID, expected: false },
    { name: '본인 id를 모를 때', speaker: SELF_ID, self: null, expected: false },
    { name: '가려진 화자·본인 id 없음', speaker: null, self: null, expected: false },
  ])('returns $expected for $name', ({ speaker, self, expected }) => {
    expect(isSelfAuthored(groupSaid(speaker), self)).toBe(expected)
  })
})

describe('filterEventStream — group 채널', () => {
  const events: readonly LoggedEvent[] = [
    groupSaid(OTHER_ID),
    groupSaid(SELF_ID),
    groupSaid(null),
    ...GAME_EVENTS,
  ].map((event, seq) => ({ seq, event }))
  const seqs = (list: readonly LoggedEvent[]) => list.map(({ seq }) => seq)

  it('drops only group talk from others when the group channel is hidden', () => {
    expect(seqs(filterEventStream(events, new Set(['group']), SELF_ID))).toEqual([1, 3, 4, 5, 6])
  })

  it('keeps group talk when another channel is hidden', () => {
    expect(seqs(filterEventStream(events, new Set(['tell']), SELF_ID))).toEqual(seqs(events))
  })
})
