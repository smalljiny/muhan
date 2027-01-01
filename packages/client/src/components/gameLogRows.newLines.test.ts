import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedCommand } from '../transport/wsClient'
import { gameLogItems, newItemCount, type GameLogView } from './gameLogRows'
import type { ChatStreamChannel } from './streamChannel'

// 올려 읽는 동안 온 새 글의 수(web-client-new-lines-button 스펙 §3.1).

const LINE = SERVER_EVENT_SAMPLES['mail:waiting']
/** 화면에 그리지 않는 이벤트. */
const STATS = SERVER_EVENT_SAMPLES['character:stats']
const TABLE: ServerEvent = { type: 'shop:list', items: [{ name: '단검', price: 30, kind: null }] }
const SAID = SERVER_EVENT_SAMPLES['chat:said']
const VIEW: GameLogView = {
  tab: 'all',
  hidden: new Set<ChatStreamChannel>(),
  selfCharacterId: 'c1',
}

interface Log {
  readonly events: readonly ServerEvent[]
  readonly commands?: readonly LoggedCommand[]
  readonly view?: Partial<GameLogView>
}

/** 이벤트에 0부터 번호를 매긴 로그에서 afterSeq 뒤의 새 글을 센다. */
function countAfter(afterSeq: number, { events, commands = [], view = {} }: Log): number {
  const logged = events.map((event, seq) => ({ seq, event }))
  return newItemCount(gameLogItems(logged, { ...VIEW, ...view }, commands), afterSeq, 'c1')
}

describe('newItemCount', () => {
  it('줄, 방 띠, 표, 알림을 저마다 하나로 센다', () => {
    const events = [LINE, LINE, roomEvent(makeRoom()), TABLE]

    expect(countAfter(0, { events })).toBe(3)
    expect(
      countAfter(0, { events, commands: [{ seq: 9, text: '연결이 끊겼습니다', notice: true }] }),
    ).toBe(4)
  })

  it('그리지 않는 이벤트와 같은 방의 갱신은 세지 않는다', () => {
    const events = [roomEvent(makeRoom()), STATS, roomEvent(makeRoom({ creatures: [] })), LINE]

    expect(countAfter(0, { events })).toBe(1)
  })

  it('내 명령 줄은 세지 않는다', () => {
    expect(countAfter(0, { events: [LINE, LINE], commands: [{ seq: 2, text: '동' }] })).toBe(1)
  })

  it('받을 때 문장을 정한 줄도 센다', () => {
    const items = gameLogItems(
      [
        {
          seq: 1,
          event: SERVER_EVENT_SAMPLES['character:options'],
          optionsDisplay: { kind: 'changed', keys: ['wimpy'] },
        },
      ],
      VIEW,
    )

    expect(items.map(({ kind }) => kind)).toEqual(['line'])
    expect(newItemCount(items, 0, 'c1')).toBe(1)
  })

  it('기준과 번호가 같은 항목은 세지 않고 그 다음부터 센다', () => {
    const events = [LINE, LINE, LINE]

    expect(countAfter(-1, { events })).toBe(3)
    expect(countAfter(1, { events })).toBe(1)
    expect(countAfter(2, { events })).toBe(0)
  })

  it('항목이 없으면 0이다', () => {
    expect(countAfter(-1, { events: [] })).toBe(0)
  })

  it('지금의 탭과 채널 표시로 보이는 것만 센다', () => {
    const events = [LINE, SAID, LINE]

    expect(countAfter(0, { events })).toBe(2)
    expect(countAfter(0, { events, view: { hidden: new Set(['say']) } })).toBe(1)
    expect(countAfter(0, { events, view: { tab: 'chat' } })).toBe(1)
  })
})
