// 사랑말 채널 분류·필터 테스트(marriage-commands 스펙 §3.7 채널).
import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import { loadHiddenChannels } from './channelFilterStorage'
import { filterEventStream, isSelfAuthored, streamChannelOf } from './streamChannel'

const SELF_ID = 'c1'

const said = (direction: 'sent' | 'received', name: string | null = '가람'): ServerEvent => ({
  type: 'marriage:said',
  direction,
  name,
  text: '사랑해',
})

const GAME_EVENTS: readonly ServerEvent[] = [
  { type: 'marriage:result', result: { kind: 'proposed', name: '가람' } },
  { type: 'marriage:notice', notice: { kind: 'proposalReceived', name: '가람' } },
]

describe('streamChannelOf — 결혼 이벤트', () => {
  it.each([said('sent'), said('received'), said('received', null)])(
    'classifies marriage:said as the marriage channel: %o',
    (event) => {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
      expect(streamChannelOf(event)).toBe('marriage')
    },
  )

  it.each(GAME_EVENTS)('classifies $type as a game line', (event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(streamChannelOf(event)).toBe('game')
  })
})

describe('isSelfAuthored — marriage:said', () => {
  it.each([
    { name: '보낸 사랑말', event: said('sent'), self: SELF_ID, expected: true },
    { name: '본인 id를 모를 때 보낸 사랑말', event: said('sent'), self: null, expected: true },
    { name: '이름이 가려진 보낸 사랑말', event: said('sent', null), self: SELF_ID, expected: true },
    { name: '받은 사랑말', event: said('received'), self: SELF_ID, expected: false },
    { name: '가려진 받은 사랑말', event: said('received', null), self: SELF_ID, expected: false },
  ])('returns $expected for $name', ({ event, self, expected }) => {
    expect(isSelfAuthored(event, self)).toBe(expected)
  })
})

describe('filterEventStream — marriage 채널', () => {
  const events: readonly LoggedEvent[] = [
    said('received'),
    said('sent'),
    said('received', null),
    ...GAME_EVENTS,
  ].map((event, seq) => ({ seq, event }))
  const seqs = (list: readonly LoggedEvent[]) => list.map(({ seq }) => seq)

  it('drops only received love talk when the marriage channel is hidden', () => {
    expect(seqs(filterEventStream(events, new Set(['marriage']), SELF_ID))).toEqual([1, 3, 4])
  })

  it('keeps love talk for a hidden set stored before the channel existed', () => {
    const hidden = loadHiddenChannels({
      getItem: () => JSON.stringify({ hidden: ['tell', 'group'] }),
    })

    expect(hidden).toEqual(new Set(['tell', 'group']))
    expect(seqs(filterEventStream(events, hidden, SELF_ID))).toEqual(seqs(events))
  })
})
