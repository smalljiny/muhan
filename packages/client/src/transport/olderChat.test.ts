// 밀려난 대화의 판정과 갱신 테스트(chat-log-retention 스펙 §3.1). 판정은 채널 표(streamChannel.ts)와 견준다.
import { describe, expect, it } from 'vitest'
import { chatSaidEventSchema, serverEventSchema, type ServerEvent } from 'shared/protocol'

import {
  streamChannelOf,
  streamChannelOfType,
  type StreamChannel,
} from '../components/streamChannel'
import { isPersonChatType, nextOlderChat, OLDER_CHAT_LIMIT } from './olderChat.js'
import type { LoggedEvent } from './wsClient.js'

type EventType = ServerEvent['type']

type EventSchemaNode =
  | { readonly shape: { readonly type: { readonly value: EventType } } }
  | { readonly options: readonly EventSchemaNode[] }

// 판별 유니언 트리의 잎마다 type 리터럴을 모은다(errorLifetime.test.ts와 같은 방법).
function collectTypes(node: EventSchemaNode): EventType[] {
  return 'shape' in node ? [node.shape.type.value] : node.options.flatMap(collectTypes)
}

const TYPES_WITHOUT_SAID = [...new Set(serverEventSchema.options.flatMap(collectTypes))].filter(
  (type) => type !== 'chat:said',
)
const SAID_CHANNELS = chatSaidEventSchema.shape.channel.options

const isPersonChannel = (channel: StreamChannel): boolean =>
  channel !== 'game' && channel !== 'notice'

const told = (seq: number): LoggedEvent => ({
  seq,
  event: { type: 'chat:told', speakerName: '가람', text: `이야기 ${seq}` },
})

describe('isPersonChatType', () => {
  it.each(TYPES_WITHOUT_SAID)('%s의 판정이 채널 표와 같다', (type) => {
    expect(isPersonChatType(type)).toBe(isPersonChannel(streamChannelOfType(type)))
  })

  it.each(SAID_CHANNELS)('chat:said %s의 판정이 채널 표와 같다', (channel) => {
    const event: ServerEvent = {
      type: 'chat:said',
      channel,
      speakerCharacterId: 'c2',
      speakerName: '가람',
      text: '안녕',
    }
    expect(isPersonChatType(event.type)).toBe(isPersonChannel(streamChannelOf(event)))
  })

  it('사람의 말인 타입은 여덟 가지다', () => {
    const types: EventType[] = ['chat:said', ...TYPES_WITHOUT_SAID]
    expect(types.filter(isPersonChatType).sort()).toEqual([
      'chat:acted',
      'chat:said',
      'chat:tellSent',
      'chat:told',
      'chat:yellEchoed',
      'family:said',
      'group:said',
      'marriage:said',
    ])
  })
})

describe('nextOlderChat', () => {
  it('빠진 사람의 말을 끝에 붙이고 입력은 바꾸지 않는다', () => {
    const before = Object.freeze([told(1)])
    const dropped = told(3)
    const after = nextOlderChat(before, dropped)
    expect(after).toEqual([told(1), dropped])
    expect(after[1]).toBe(dropped)
  })

  it('상한을 넘으면 가장 오래된 것을 뺀다', () => {
    const full = Array.from({ length: OLDER_CHAT_LIMIT }, (_, seq) => told(seq))
    const after = nextOlderChat(full, told(OLDER_CHAT_LIMIT))
    expect(OLDER_CHAT_LIMIT).toBe(100)
    expect(after.map(({ seq }) => seq)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1))
  })

  it.each<{ name: string; dropped: LoggedEvent | undefined }>([
    { name: '빠지는 것이 없으면', dropped: undefined },
    { name: '게임 이벤트가 빠지면', dropped: { seq: 5, event: { type: 'mail:waiting' } } },
    {
      name: '공지가 빠지면',
      dropped: {
        seq: 5,
        event: { type: 'chat:notice', notice: { kind: 'prestige', name: '가람' } },
      },
    },
  ])('$name 같은 참조를 돌려준다', ({ dropped }) => {
    const before = [told(1)]
    expect(nextOlderChat(before, dropped)).toBe(before)
  })
})
