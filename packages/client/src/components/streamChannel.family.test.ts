// 패거리말 채널 분류·필터 테스트(family-talk-news 스펙 §3.4·D11).
import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import { filterEventStream, isSelfAuthored, streamChannelOf } from './streamChannel'

const SELF_ID = 'c1'
const OTHER_ID = 'c2'

const familySaid = (speakerCharacterId: string): ServerEvent => ({
  type: 'family:said',
  speakerCharacterId,
  speakerName: '가람',
  text: '안녕',
})
const NEWS_SHOWN: ServerEvent = { type: 'family:newsShown', lines: ['모여라'] }

describe('streamChannelOf — 패거리말·패거리공지', () => {
  it.each([
    { event: familySaid(OTHER_ID), channel: 'family' },
    { event: NEWS_SHOWN, channel: 'game' },
  ])('classifies $event.type as $channel', ({ event, channel }) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(streamChannelOf(event)).toBe(channel)
  })
})

describe('isSelfAuthored — family:said', () => {
  it.each([
    { name: '본인 패거리말', speaker: SELF_ID, self: SELF_ID, expected: true },
    { name: '타인 패거리말', speaker: OTHER_ID, self: SELF_ID, expected: false },
    { name: '본인 id를 모를 때', speaker: SELF_ID, self: null, expected: false },
  ])('returns $expected for $name', ({ speaker, self, expected }) => {
    expect(isSelfAuthored(familySaid(speaker), self)).toBe(expected)
  })
})

describe('filterEventStream — family 채널', () => {
  const events: readonly LoggedEvent[] = [
    familySaid(OTHER_ID),
    familySaid(SELF_ID),
    NEWS_SHOWN,
  ].map((event, seq) => ({ seq, event }))
  const seqs = (list: readonly LoggedEvent[]) => list.map(({ seq }) => seq)

  it('drops only family talk from others when the family channel is hidden', () => {
    expect(seqs(filterEventStream(events, new Set(['family']), SELF_ID))).toEqual([1, 2])
  })

  it('keeps family talk when another channel is hidden', () => {
    expect(seqs(filterEventStream(events, new Set(['group']), SELF_ID))).toEqual(seqs(events))
  })
})
