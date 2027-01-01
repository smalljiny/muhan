import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { gameLogItems, type GameLogView } from './gameLogRows'
import type { BoardArticleEvent, BoardListingEvent, ShopListEvent } from './logTable'
import { CHAT_STREAM_CHANNELS, type ChatStreamChannel } from './streamChannel'

// 표를 받은 방(docs/specs/transport-shell.md 「로그 안의 표」) — 지금 방의 표인지, Tab이 가는 가장 최근 표, 다음 글.

const NOTICE = SERVER_EVENT_SAMPLES['mail:waiting']
const SHOP: ShopListEvent = { type: 'shop:list', items: [{ name: '단검', price: 30, kind: null }] }
const EMPTY_LISTING: BoardListingEvent = { type: 'board:listing', entries: [] }

const entry = (number: number): BoardListingEvent['entries'][number] => ({
  number,
  author: '철수',
  postedAt: 0,
  lineCount: 1,
  readnum: 0,
  title: '공지',
})
const listing = (...numbers: number[]): BoardListingEvent => ({
  type: 'board:listing',
  entries: numbers.map(entry),
})
const article = (number: number): BoardArticleEvent => ({
  type: 'board:article',
  ...entry(number),
  lines: ['안녕'],
})
const room = (roomId: number, obscured?: 'dark' | 'blind') =>
  roomEvent(makeRoom({ roomId, ...(obscured && { obscured }) }))

const logged = (events: readonly ServerEvent[]): LoggedEvent[] =>
  events.map((event, seq) => ({ seq, event }))

/** 앞이 상한으로 빠진 로그. 첫 방 이벤트에 그 앞의 방을 적는다. */
function trimmed(events: readonly ServerEvent[], previousRoomId: number): LoggedEvent[] {
  const first = events.findIndex(({ type }) => type === 'world:room')
  return logged(events).map((it) =>
    it.seq === first ? { ...it, previousRoom: { roomId: previousRoomId } } : it,
  )
}

function tablesOf(events: readonly LoggedEvent[], overrides: Partial<GameLogView> = {}) {
  const view: GameLogView = {
    tab: 'all',
    hidden: new Set<ChatStreamChannel>(),
    selfCharacterId: 'c1',
    ...overrides,
  }
  return gameLogItems(events, view).flatMap((item) => (item.kind === 'table' ? [item] : []))
}

const heres = (events: readonly LoggedEvent[]) => tablesOf(events).map(({ here }) => here)
const latests = (events: readonly LoggedEvent[]) => tablesOf(events).map(({ latest }) => latest)
const nexts = (events: readonly LoggedEvent[]) =>
  tablesOf(events).flatMap(({ event, nextNumber }) =>
    event.type === 'board:article' ? [nextNumber] : [],
  )

describe('gameLogItems 표를 받은 방', () => {
  it('앞선 가장 최근 방에서 받은 것이다', () => {
    expect(heres(logged([room(1), SHOP, room(2), listing(12), article(12)]))).toEqual([
      false,
      true,
      true,
    ])
  })

  it('같은 방의 갱신은 방을 바꾸지 않는다', () => {
    expect(heres(logged([room(1), SHOP, room(1)]))).toEqual([true])
  })

  it('되돌아오면 다시 지금 방의 것이고, 다녀온 방의 것이 아니게 된다', () => {
    expect(heres(logged([room(1), SHOP, room(2), SHOP, room(1)]))).toEqual([true, false])
  })

  it('앞선 방이 상한으로 빠졌으면 뒤의 첫 방이 적어 둔 앞의 방이다', () => {
    expect(heres(trimmed([SHOP, room(2)], 1))).toEqual([false])
    expect(heres(trimmed([SHOP, room(1)], 1))).toEqual([true])
    expect(heres(trimmed([SHOP, room(2), room(1)], 1))).toEqual([true])
    // 뒤의 방이 여럿이어도 첫 방의 것을 쓴다.
    expect(heres(trimmed([SHOP, room(2), room(3)], 3))).toEqual([true])
  })

  it('방 이벤트가 없거나 적어 둔 앞의 방이 없으면 지금 방의 것이다', () => {
    expect(heres(logged([SHOP, listing(12), article(12)]))).toEqual([true, true, true])
    expect(heres(logged([SHOP, room(1)]))).toEqual([true])
    expect(heres(logged([SHOP, room(1), SHOP, room(2)]))).toEqual([true, false])
  })

  it.each(['dark', 'blind'] as const)('가려진 방(%s)도 번호로 견준다', (obscured) => {
    expect(heres(logged([room(1), SHOP, room(1, obscured)]))).toEqual([true])
    expect(heres(logged([room(1), SHOP, room(2, obscured)]))).toEqual([false])
    expect(heres(logged([room(1, obscured), SHOP, room(1)]))).toEqual([true])
    expect(heres(logged([room(1), room(2, obscured), SHOP, room(1)]))).toEqual([false])
  })

  it('탭과 채널 표시를 바꿔도 결과가 같다', () => {
    const events = trimmed([SHOP, room(2), listing(12, 11), room(1), article(12), NOTICE], 1)
    const everyChannel = new Set(CHAT_STREAM_CHANNELS.map(({ id }) => id))
    const all = tablesOf(events)
    expect(all.map(({ here, latest, nextNumber }) => [here, latest, nextNumber])).toEqual([
      [true, true, null],
      [false, false, null],
      [true, true, null],
    ])
    expect(tablesOf(events, { hidden: everyChannel })).toEqual(all)
    // 표는 전체 탭에만 있다.
    for (const tab of ['combat', 'chat'] as const) {
      expect(tablesOf(events, { tab, hidden: everyChannel })).toEqual([])
    }
  })

  it('입력을 바꾸지 않는다', () => {
    const events = trimmed([SHOP, room(2), listing(12), room(1)], 1)
    const before = structuredClone(events)
    tablesOf(events)
    expect(events).toEqual(before)
  })
})

describe('gameLogItems 지금 방의 가장 최근 표', () => {
  it('다른 방에서 같은 종류의 표를 받고 돌아와도 이 방에서 받은 가장 최근 것이다', () => {
    const events = logged([room(1), SHOP, SHOP, listing(12), room(2), SHOP, listing(9), room(1)])
    expect(latests(events)).toEqual([false, true, true, false, false])
  })

  it('다른 방의 표만 있으면 없다', () => {
    expect(latests(logged([room(1), SHOP, article(12), room(2)]))).toEqual([false, false])
  })
})

describe('gameLogItems 같은 방의 다음 글', () => {
  it('다른 방의 목록에서 찾지 않는다', () => {
    expect(nexts(logged([room(1), listing(12, 11), room(2), article(12)]))).toEqual([null])
  })

  it('가장 최근 목록이 다른 방의 것이면 더 앞선 목록을 보지 않는다', () => {
    const between = (event: ServerEvent) =>
      nexts(logged([room(1), listing(12, 11), room(2), event, room(1), article(12)]))
    expect(between(listing(12, 10))).toEqual([null])
    expect(between(EMPTY_LISTING)).toEqual([null])
    expect(between(SHOP)).toEqual([11])
  })

  it('글과 목록을 같은 방에서 받았으면 방을 떠난 뒤에도 같다', () => {
    expect(nexts(logged([room(1), listing(12, 11), article(12), room(2)]))).toEqual([11])
  })

  it('앞선 방이 빠진 목록과 글도 방을 견준다', () => {
    expect(nexts(trimmed([listing(12, 11), room(2), article(12)], 1))).toEqual([null])
    expect(nexts(trimmed([listing(12, 11), room(2), room(1), article(12)], 1))).toEqual([11])
  })
})
