// 채널 분류·필터 순수 함수 테스트(chat-channel-stream-filter 스펙 §3.2·§3.3·§3.9).
import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import type { LoggedEvent } from '../transport/wsClient'
import type { ChatSaidEvent } from './chatSaidParts'
import { logCategoryOf } from './logCategory'
import {
  CHAT_STREAM_CHANNELS,
  filterEventStream,
  isSelfAuthored,
  streamChannelOf,
  streamChannelOfType,
  type ChatStreamChannel,
  type StreamChannel,
} from './streamChannel'

type EventType = ServerEvent['type']
type ChatActed = Extract<ServerEvent, { type: 'chat:acted' }>

// 새 타입을 더하면 이 표에 행을 더한다. 사람이 보낸 채팅이면 `streamChannel.ts` `CHAT_TYPE_CHANNEL`에도 넣는다.
// Record가 chat:said를 뺀 이벤트 타입 전체를 키로 요구해, 빠진 타입은 컴파일 오류로 드러난다(D10).
const EXPECTED: Readonly<Record<Exclude<EventType, 'chat:said'>, StreamChannel>> = {
  // 채팅 채널 — 사람이 보낸 채팅과 서버 공지.
  'chat:yellEchoed': 'yell',
  'chat:tellSent': 'tell',
  'chat:told': 'tell',
  'chat:acted': 'action',
  'chat:notice': 'notice',
  'group:said': 'group',
  'family:said': 'family',
  'marriage:said': 'marriage',
  // 그 밖은 게임 줄이라 늘 보인다.
  error: 'game',
  'alias:table': 'game',
  'bank:list': 'game',
  'bank:result': 'game',
  'bank:observed': 'game',
  'board:listing': 'game',
  'board:composing': 'game',
  'board:posted': 'game',
  'board:article': 'game',
  'board:deleted': 'game',
  'board:observed': 'game',
  'character:stats': 'game',
  'character:spells': 'game',
  'character:options': 'game',
  'character:optionCleared': 'game',
  'character:optionSet': 'game',
  'character:saved': 'game',
  'chat:ignoreList': 'game',
  'chat:ignoreChanged': 'game',
  'combat:attacked': 'game',
  'combat:round': 'game',
  'combat:observed': 'game',
  'combat:aggro': 'game',
  'combat:drainObserved': 'game',
  'combat:flee': 'game',
  'combat:weaponDropped': 'game',
  'combat:state': 'game',
  'combat:upDmgResult': 'game',
  'combat:upDmgObserved': 'game',
  'combat:upDmgExpired': 'game',
  'combat:pvpAttacked': 'game',
  'combat:pvpReceived': 'game',
  'combat:pvpObserved': 'game',
  'debug:echo:result': 'game',
  'finger:result': 'game',
  'admin:result': 'game',
  'vote:composing': 'game',
  'vote:recorded': 'game',
  'forge:composing': 'game',
  'forge:made': 'game',
  'forge:observed': 'game',
  'info:result': 'game',
  'info:observed': 'game',
  'inventory:snapshot': 'game',
  'inventory:added': 'game',
  'inventory:removed': 'game',
  'inventory:updated': 'game',
  'item:gotGold': 'game',
  'item:observed': 'game',
  'item:got': 'game',
  'item:dropped': 'game',
  'item:droppedGold': 'game',
  'item:put': 'game',
  'item:taken': 'game',
  'item:gotAll': 'game',
  'item:equipped': 'game',
  'item:unequipped': 'game',
  'item:burned': 'game',
  'item:incinerated': 'game',
  'item:incinerateObserved': 'game',
  'item:traded': 'game',
  'item:tradeObserved': 'game',
  'talk:replied': 'game',
  'talk:observed': 'game',
  'item:renamed': 'game',
  'item:renameObserved': 'game',
  'item:remembered': 'game',
  'item:rememberObserved': 'game',
  'item:bounced': 'game',
  'item:consumed': 'game',
  'item:given': 'game',
  'item:received': 'game',
  'item:giveObserved': 'game',
  'magic:cast': 'game',
  'magic:received': 'game',
  'magic:observed': 'game',
  'magic:debuffObserved': 'game',
  'magic:buffReceived': 'game',
  'magic:buffObserved': 'game',
  'magic:pvpReceived': 'game',
  'magic:pvpObserved': 'game',
  'magic:debuffReceived': 'game',
  'mail:composing': 'game',
  'mail:sent': 'game',
  'mail:letters': 'game',
  'mail:deleted': 'game',
  'mail:waiting': 'game',
  'group:followed': 'game',
  'group:lost': 'game',
  'group:members': 'game',
  'group:notice': 'game',
  'family:composing': 'game',
  'family:result': 'game',
  'family:notice': 'game',
  'family:listing': 'game',
  'family:newsShown': 'game',
  'marriage:result': 'game',
  'marriage:notice': 'game',
  'house:inviteList': 'game',
  'house:inviteChanged': 'game',
  'map:result': 'game',
  'quest:completed': 'game',
  'quest:alreadyCompleted': 'game',
  'memo:written': 'game',
  'memo:delivered': 'game',
  'merchant:list': 'game',
  'merchant:result': 'game',
  'merchant:observed': 'game',
  'progress:trained': 'game',
  'progress:studied': 'game',
  'progress:taught': 'game',
  'progress:learned': 'game',
  'progress:teachObserved': 'game',
  'progress:classChangeComposing': 'game',
  'progress:classChanged': 'game',
  'progress:statUpgraded': 'game',
  'character:title': 'game',
  'character:described': 'game',
  'session:characterList': 'game',
  'session:nameRejected': 'game',
  'session:entered': 'game',
  'session:resumed': 'game',
  'session:farewell': 'game',
  'shop:list': 'game',
  'shop:result': 'game',
  'shop:observed': 'game',
  'skill:selfBuffResult': 'game',
  'skill:selfBuffObserved': 'game',
  'skill:selfBuffExpired': 'game',
  'skill:meleeResult': 'game',
  'skill:meleeReceived': 'game',
  'skill:meleeObserved': 'game',
  'skill:turnCooldownResult': 'game',
  'skill:turnCooldownObserved': 'game',
  'system:hello': 'game',
  'system:reload': 'game',
  'world:unveiled': 'game',
  'world:room': 'game',
  'world:presence': 'game',
  'world:wandered': 'game',
  'world:hid': 'game',
  'world:hideObserved': 'game',
  'world:itemHid': 'game',
  'world:itemHideObserved': 'game',
  'world:searched': 'game',
  'world:searchObserved': 'game',
  'world:tracked': 'game',
  'world:trackObserved': 'game',
  'world:peeked': 'game',
  'world:peekNoticed': 'game',
  'world:peekObserved': 'game',
  'world:stole': 'game',
  'world:stealNoticed': 'game',
  'world:stealObserved': 'game',
  'world:doorResult': 'game',
  'world:doorObserved': 'game',
  'world:fell': 'game',
  'world:fellObserved': 'game',
  'world:recalled': 'game',
  'world:recallObserved': 'game',
  'world:prepared': 'game',
  'world:prepareObserved': 'game',
  'world:stealthFailed': 'game',
}

// chat:said는 channel 값으로 갈라지므로 갈래마다 따로 본다.
const SAID_EXPECTED: Readonly<Record<ChatSaidEvent['channel'], ChatStreamChannel>> = {
  say: 'say',
  yell: 'yell',
  pose: 'pose',
  broadcast: 'broadcast',
  cheer: 'cheer',
}

const ALL_TYPES = Object.keys(EXPECTED) as (keyof typeof EXPECTED)[]
const SAID_CHANNELS = Object.keys(SAID_EXPECTED) as ChatSaidEvent['channel'][]

const SELF_ID = 'c1'
const OTHER_ID = 'c2'

const said = (
  channel: ChatSaidEvent['channel'],
  speakerCharacterId: string | null,
): ChatSaidEvent => ({
  type: 'chat:said',
  channel,
  speakerCharacterId,
  speakerName: speakerCharacterId === null ? null : '가람',
  text: '안녕',
})

const acted = (perspective: ChatActed['perspective'], actorCharacterId: string): ChatActed => ({
  type: 'chat:acted',
  action: '웃어',
  perspective,
  actorCharacterId,
  actorName: '가람',
})

const TELL_SENT: ServerEvent = { type: 'chat:tellSent', targetName: '가람', text: '안녕' }
const TOLD: ServerEvent = { type: 'chat:told', speakerName: '가람', text: '안녕' }
const NOTICE: ServerEvent = { type: 'chat:notice', notice: { kind: 'prestige', name: '가람' } }
const YELL_ECHOED: ServerEvent = { type: 'chat:yellEchoed', text: '도와줘' }
const MAIL_WAITING: ServerEvent = { type: 'mail:waiting' }
const IGNORE_LIST: ServerEvent = { type: 'chat:ignoreList', names: ['가람'] }

const log = (...events: ServerEvent[]): readonly LoggedEvent[] =>
  Object.freeze(events.map((event, seq) => Object.freeze({ seq, event })))

const seqs = (events: readonly LoggedEvent[]): number[] => events.map(({ seq }) => seq)

describe('streamChannelOfType', () => {
  it.each(ALL_TYPES)('classifies %s as the expected channel', (type) => {
    expect(streamChannelOfType(type)).toBe(EXPECTED[type])
  })
})

describe('streamChannelOf', () => {
  it.each(SAID_CHANNELS)('classifies chat:said %s by its channel', (channel) => {
    const event = said(channel, OTHER_ID)
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(streamChannelOf(event)).toBe(SAID_EXPECTED[channel])
  })

  it.each([
    YELL_ECHOED,
    TELL_SENT,
    TOLD,
    acted('actor', SELF_ID),
    acted('target', OTHER_ID),
    acted('observer', OTHER_ID),
    NOTICE,
    IGNORE_LIST,
    MAIL_WAITING,
  ])('agrees with streamChannelOfType for $type', (event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(streamChannelOf(event)).toBe(streamChannelOfType(event.type))
  })
})

describe('CHAT_STREAM_CHANNELS', () => {
  it('lists the eleven chat channels in display order with labels', () => {
    expect(CHAT_STREAM_CHANNELS).toEqual([
      { id: 'say', label: '말' },
      { id: 'pose', label: '표현' },
      { id: 'action', label: '감정표현' },
      { id: 'yell', label: '외침' },
      { id: 'tell', label: '이야기' },
      { id: 'group', label: '그룹말' },
      { id: 'family', label: '패거리말' },
      { id: 'marriage', label: '사랑말' },
      { id: 'broadcast', label: '잡담' },
      { id: 'cheer', label: '환호' },
      { id: 'notice', label: '공지' },
    ])
  })

  it.each(SAID_CHANNELS)('labels %s like its log line category', (channel) => {
    const { label } = logCategoryOf(said(channel, OTHER_ID), SELF_ID)
    expect(CHAT_STREAM_CHANNELS).toContainEqual({ id: SAID_EXPECTED[channel], label })
  })

  it('has no duplicate ids', () => {
    expect(new Set(CHAT_STREAM_CHANNELS.map(({ id }) => id)).size).toBe(11)
  })
})

describe('isSelfAuthored', () => {
  it.each(SAID_CHANNELS)('recognizes own chat:said on %s', (channel) => {
    expect(isSelfAuthored(said(channel, SELF_ID), SELF_ID)).toBe(true)
  })

  it.each<{ name: string; event: ServerEvent; self: string | null; expected: boolean }>([
    { name: '타인 말', event: said('say', OTHER_ID), self: SELF_ID, expected: false },
    { name: '타인 잡담', event: said('broadcast', OTHER_ID), self: SELF_ID, expected: false },
    { name: '본인 id를 모를 때의 말', event: said('say', SELF_ID), self: null, expected: false },
    { name: '투명 화자의 말', event: said('say', null), self: SELF_ID, expected: false },
    { name: '투명 화자·본인 id 없음', event: said('say', null), self: null, expected: false },
    { name: '이야기 발신 확인', event: TELL_SENT, self: SELF_ID, expected: true },
    { name: '본인 id 없는 이야기 발신', event: TELL_SENT, self: null, expected: true },
    { name: '이야기 수신', event: TOLD, self: SELF_ID, expected: false },
    { name: '감정표현 actor', event: acted('actor', SELF_ID), self: SELF_ID, expected: true },
    {
      name: '본인 id 없는 감정표현 actor',
      event: acted('actor', SELF_ID),
      self: null,
      expected: true,
    },
    { name: '감정표현 target', event: acted('target', OTHER_ID), self: SELF_ID, expected: false },
    {
      name: '감정표현 observer',
      event: acted('observer', OTHER_ID),
      self: SELF_ID,
      expected: false,
    },
    { name: '게임 줄', event: MAIL_WAITING, self: SELF_ID, expected: false },
  ])('returns $expected for $name', ({ event, self, expected }) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(isSelfAuthored(event, self)).toBe(expected)
  })
})

describe('filterEventStream', () => {
  it('returns the same reference when nothing is hidden', () => {
    const events = log(said('say', OTHER_ID), MAIL_WAITING)
    expect(filterEventStream(events, new Set(), SELF_ID)).toBe(events)
  })

  it('returns an empty list for empty input', () => {
    expect(filterEventStream([], new Set(['say']), SELF_ID)).toEqual([])
  })

  it('keeps game lines even when every chat channel is hidden', () => {
    const events = log(MAIL_WAITING, NOTICE, IGNORE_LIST, YELL_ECHOED, TOLD)
    const hidden = new Set(CHAT_STREAM_CHANNELS.map(({ id }) => id))
    expect(seqs(filterEventStream(events, hidden, SELF_ID))).toEqual([0, 2])
  })

  it('drops others in a hidden channel but keeps own lines, in order', () => {
    const events = log(
      said('broadcast', OTHER_ID),
      said('say', OTHER_ID),
      said('broadcast', SELF_ID),
      MAIL_WAITING,
      said('broadcast', null),
      TOLD,
    )
    expect(seqs(filterEventStream(events, new Set(['broadcast']), SELF_ID))).toEqual([1, 2, 3, 5])
  })

  it('does not mutate frozen input and keeps item references', () => {
    const events = log(said('say', OTHER_ID), NOTICE)
    const result = filterEventStream(events, new Set(['say']), SELF_ID)
    expect(result).toHaveLength(1)
    expect(result[0]).toBe(events[1])
  })
})
