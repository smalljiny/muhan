// 채널 필터 불변식 property(chat-channel-stream-filter 스펙 §3.9 성질 1~5).
import fc from 'fast-check'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import type { ChatSaidEvent } from './chatSaidParts'
import {
  CHAT_STREAM_CHANNELS,
  filterEventStream,
  isSelfAuthored,
  streamChannelOf,
  type ChatStreamChannel,
} from './streamChannel'

// 화자 id — 표시 이름과 짝을 지어 둘이 함께 null이거나 함께 문자열이게 한다(와이어 규칙).
const CHARACTERS = [
  { id: 'c1', name: '개발전사' },
  { id: 'c2', name: '무한도사' },
  { id: 'c3', name: '가람' },
] as const

// 키가 채널 열거 전체라 열거가 늘면 생성기에서 빠지지 않고 컴파일 오류가 난다.
const SAID_CHANNEL_KEYS: Readonly<Record<ChatSaidEvent['channel'], true>> = {
  say: true,
  yell: true,
  pose: true,
  broadcast: true,
  cheer: true,
}
const SAID_CHANNELS = Object.keys(SAID_CHANNEL_KEYS) as ChatSaidEvent['channel'][]
const PERSPECTIVES = ['actor', 'target', 'observer'] as const

const character = fc.constantFrom(...CHARACTERS)
const text = fc.constantFrom('안녕', '도와줘', 'hello')

const chatSaid = fc
  .record({
    channel: fc.constantFrom(...SAID_CHANNELS),
    speaker: fc.option(character, { nil: null }),
    text,
  })
  .map(({ channel, speaker, text }): ServerEvent => ({
    type: 'chat:said',
    channel,
    speakerCharacterId: speaker?.id ?? null,
    speakerName: speaker?.name ?? null,
    text,
  }))

const chatActed = fc
  .record({
    perspective: fc.constantFrom(...PERSPECTIVES),
    actor: character,
    hiddenActor: fc.boolean(),
  })
  .map(({ perspective, actor, hiddenActor }): ServerEvent => {
    // actor 시점은 행위자 이름을 반드시 싣는다.
    const visible = perspective === 'actor' || !hiddenActor
    return {
      type: 'chat:acted',
      action: '웃어',
      perspective,
      actorCharacterId: visible ? actor.id : null,
      actorName: visible ? actor.name : null,
    }
  })

const otherChat = fc.oneof(
  text.map((text): ServerEvent => ({ type: 'chat:yellEchoed', text })),
  fc
    .record({ who: character, text })
    .map(({ who, text }): ServerEvent => ({ type: 'chat:tellSent', targetName: who.name, text })),
  fc
    .record({ who: fc.option(character, { nil: null }), text })
    .map(({ who, text }): ServerEvent => ({
      type: 'chat:told',
      speakerName: who?.name ?? null,
      text,
    })),
  character.map(({ name }): ServerEvent => ({
    type: 'chat:notice',
    notice: { kind: 'prestige', name },
  })),
)

const gameEvent = fc.constantFrom<ServerEvent>(
  { type: 'error', code: 'rule_rejected', message: '거부' },
  { type: 'chat:ignoreList', names: ['가람'] },
  { type: 'combat:upDmgResult', succeeded: true },
  { type: 'item:got', itemName: '단검' },
  { type: 'mail:waiting' },
)

const serverEvent = fc.oneof(chatSaid, chatActed, otherChat, gameEvent)

/** seq가 단조 증가하는 로그 — 상한으로 앞 항목이 빠진 경우처럼 0이 아닌 값에서 시작할 수 있다. */
const eventLog = fc
  .record({ start: fc.nat({ max: 500 }), events: fc.array(serverEvent, { maxLength: 30 }) })
  .map(({ start, events }): readonly LoggedEvent[] =>
    events.map((event, index) => ({ seq: start + index, event })),
  )

const channel = fc.constantFrom(...CHAT_STREAM_CHANNELS.map(({ id }) => id))
const hiddenSet = fc.uniqueArray(channel).map((ids): ReadonlySet<ChatStreamChannel> => new Set(ids))
const selfId = fc.constantFrom(null, ...CHARACTERS.map(({ id }) => id), 'unrelated')

describe('filterEventStream property', () => {
  it('생성기가 만드는 이벤트는 모두 와이어 유효하다', () => {
    fc.assert(
      fc.property(serverEvent, (event) => {
        expect(serverEventSchema.safeParse(event).success).toBe(true)
      }),
    )
  })

  it('결과는 입력의 부분 수열이고 항목 참조가 같다', () => {
    fc.assert(
      fc.property(eventLog, hiddenSet, selfId, (events, hidden, self) => {
        const positions = filterEventStream(events, hidden, self).map((item) =>
          events.indexOf(item),
        )
        expect(positions).not.toContain(-1)
        expect(positions).toEqual([...new Set(positions)].sort((a, b) => a - b))
      }),
    )
  })

  it('game 항목과 본인 항목은 모두 남는다', () => {
    fc.assert(
      fc.property(eventLog, hiddenSet, selfId, (events, hidden, self) => {
        const result = new Set(filterEventStream(events, hidden, self))
        const mustStay = events.filter(
          ({ event }) => streamChannelOf(event) === 'game' || isSelfAuthored(event, self),
        )
        expect(mustStay.every((item) => result.has(item))).toBe(true)
      }),
    )
  })

  it('빠지는 항목은 끈 채널의 본인 아닌 항목과 정확히 같다', () => {
    fc.assert(
      fc.property(eventLog, hiddenSet, selfId, (events, hidden, self) => {
        const result = new Set(filterEventStream(events, hidden, self))
        for (const item of events) {
          const itemChannel = streamChannelOf(item.event)
          const inHidden = itemChannel !== 'game' && hidden.has(itemChannel)
          expect(!result.has(item)).toBe(inHidden && !isSelfAuthored(item.event, self))
        }
      }),
    )
  })

  it('끈 채널이 없으면 입력 참조를 그대로 돌려준다', () => {
    fc.assert(
      fc.property(eventLog, selfId, (events, self) => {
        expect(filterEventStream(events, new Set(), self)).toBe(events)
      }),
    )
  })

  it('채널을 더 끄면 결과는 줄기만 한다', () => {
    fc.assert(
      fc.property(eventLog, hiddenSet, hiddenSet, selfId, (events, base, extra, self) => {
        const wider = new Set([...base, ...extra])
        const baseResult = new Set(filterEventStream(events, base, self))
        const widerResult = filterEventStream(events, wider, self)
        expect(widerResult.every((item) => baseResult.has(item))).toBe(true)
      }),
    )
  })

  it('한 채널을 끄면 그 채널 줄만 빠지고 다시 켜면 원래 결과와 같다', () => {
    fc.assert(
      fc.property(eventLog, hiddenSet, channel, selfId, (events, hidden, id, self) => {
        const before = new Set([...hidden].filter((other) => other !== id))
        const original = filterEventStream(events, before, self)
        const toggled = new Set(before).add(id)
        const lost = original.filter(
          (item) => !filterEventStream(events, toggled, self).includes(item),
        )
        expect(lost.every(({ event }) => streamChannelOf(event) === id)).toBe(true)
        toggled.delete(id)
        expect(filterEventStream(events, toggled, self)).toEqual(original)
      }),
    )
  })
})
