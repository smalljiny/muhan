// WsClient가 이벤트 로그의 상한에 밀려난 사람의 말을 olderChat에 두는지 보는 테스트(chat-log-retention 스펙 §3.1).
import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import { connectedHarness } from '../test/wsHarness.testutil.js'
import { OLDER_CHAT_LIMIT } from './olderChat.js'
import { EVENT_LOG_LIMIT } from './wsClient.js'

type Harness = ReturnType<typeof connectedHarness>

const GAME: ServerEvent = { type: 'mail:waiting' }
const NOTICE: ServerEvent = { type: 'chat:notice', notice: { kind: 'prestige', name: '가람' } }
const told = (text: string): ServerEvent => ({ type: 'chat:told', speakerName: '가람', text })
const said = (channel: 'say' | 'yell' | 'pose' | 'broadcast' | 'cheer'): ServerEvent => ({
  type: 'chat:said',
  channel,
  speakerCharacterId: 'c2',
  speakerName: '가람',
  text: '안녕',
})

const PERSON_EVENTS: readonly ServerEvent[] = [
  said('say'),
  said('yell'),
  said('pose'),
  said('broadcast'),
  said('cheer'),
  { type: 'chat:yellEchoed', text: '도와줘' },
  { type: 'chat:tellSent', targetName: '가람', text: '안녕' },
  told('안녕'),
  { type: 'group:said', speakerCharacterId: 'c2', speakerName: '가람', text: '안녕' },
  { type: 'family:said', speakerCharacterId: 'c2', speakerName: '가람', text: '안녕' },
  { type: 'marriage:said', direction: 'received', name: '가람', text: '안녕' },
  {
    type: 'chat:acted',
    action: '웃어',
    perspective: 'observer',
    actorCharacterId: 'c2',
    actorName: '가람',
  },
]

function emitGame(h: Harness, count: number): void {
  for (let i = 0; i < count; i++) h.last().emit(GAME)
}

const snapshotOf = (h: Harness) => h.client.getSnapshot()

/** 이야기 하나가 밀려나 olderChat에 있는 하네스. */
function harnessWithOlderTell(): Harness {
  const h = connectedHarness()
  h.last().emit(told('먼저 한 이야기'))
  emitGame(h, EVENT_LOG_LIMIT)
  expect(snapshotOf(h).olderChat.map(({ seq }) => seq)).toEqual([0])
  return h
}

describe('WsClient olderChat', () => {
  it('처음에는 비어 있다', () => {
    expect(snapshotOf(connectedHarness()).olderChat).toEqual([])
  })

  it.each(PERSON_EVENTS)('%j 줄은 events에서 빠질 때 그대로 옮겨진다', (event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    const h = connectedHarness()
    h.client.logCommand('동')
    h.last().emit(event)
    emitGame(h, EVENT_LOG_LIMIT - 1)
    const line = snapshotOf(h).events[0]
    expect(line).toEqual({ seq: 1, event })
    expect(snapshotOf(h).olderChat).toEqual([])

    emitGame(h, 1)
    const { events, olderChat } = snapshotOf(h)
    expect(events[0]?.seq).toBe(2)
    expect(events).toHaveLength(EVENT_LOG_LIMIT)
    expect(olderChat).toHaveLength(1)
    expect(olderChat[0]).toBe(line)
  })

  it('101번째가 들어가면 가장 오래된 것이 빠져 100건이다', () => {
    const h = connectedHarness()
    for (let i = 0; i <= OLDER_CHAT_LIMIT; i++) h.last().emit(told(`이야기 ${i}`))
    emitGame(h, EVENT_LOG_LIMIT - 1)
    const seqs = () => snapshotOf(h).olderChat.map(({ seq }) => seq)
    expect(seqs()).toEqual(Array.from({ length: 100 }, (_, i) => i))

    emitGame(h, 1)
    expect(seqs()).toEqual(Array.from({ length: 100 }, (_, i) => i + 1))
  })

  it('공지와 게임 이벤트가 빠질 때는 참조가 그대로다', () => {
    const h = connectedHarness()
    h.last().emit(told('먼저 한 이야기')) // 0
    h.last().emit(NOTICE) // 1
    emitGame(h, EVENT_LOG_LIMIT - 1)
    const before = snapshotOf(h).olderChat
    expect(before.map(({ seq }) => seq)).toEqual([0])

    emitGame(h, 1)
    expect(snapshotOf(h).events[0]?.seq).toBe(2)
    expect(snapshotOf(h).olderChat).toBe(before)
    emitGame(h, 1)
    expect(snapshotOf(h).events[0]?.seq).toBe(3)
    expect(snapshotOf(h).olderChat).toBe(before)
  })

  it('재접속과 다른 캐릭터의 입장 뒤에도 남는다', () => {
    const h = harnessWithOlderTell()
    h.last().emit({ type: 'session:entered', characterId: 'c1' })
    const before = snapshotOf(h).olderChat

    h.client.reconnect()
    h.last().fireOpen()
    expect(snapshotOf(h).olderChat).toBe(before)

    h.last().emit({ type: 'session:entered', characterId: 'c9' })
    expect(snapshotOf(h).session.characterId).toBe('c9')
    expect(snapshotOf(h).olderChat).toBe(before)
    expect(before.map(({ seq }) => seq)).toEqual([0])
  })
})
