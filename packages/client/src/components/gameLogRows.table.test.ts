import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { gameLogItems, lastVisibleSeq, type GameLogItem, type GameLogView } from './gameLogRows'
import type { LogTab } from './logCategory'
import type {
  BoardArticleEvent,
  BoardListingEvent,
  MailLettersEvent,
  ShopListEvent,
} from './logTable'
import { CHAT_STREAM_CHANNELS, type ChatStreamChannel } from './streamChannel'

// 로그 항목 가운데 표(web-client-log-tables 스펙 §3.1). 표의 내용은 logTable.test.ts가 본다.

const NOTICE = SERVER_EVENT_SAMPLES['mail:waiting']
const STATS = SERVER_EVENT_SAMPLES['character:stats']

const SHOP: ShopListEvent = { type: 'shop:list', items: [{ name: '단검', price: 30 }] }
const LETTERS: MailLettersEvent = {
  type: 'mail:letters',
  letters: [{ sender: '나래', sentAt: 0, lines: ['안녕'] }],
}
const EMPTY_SHOP: ShopListEvent = { type: 'shop:list', items: [] }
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

function itemsOf(
  events: readonly ServerEvent[],
  overrides: Partial<GameLogView> = {},
): readonly GameLogItem[] {
  const logged = events.map((event, seq): LoggedEvent => ({ seq, event }))
  return gameLogItems(logged, {
    tab: 'all',
    hidden: new Set<ChatStreamChannel>(),
    selfCharacterId: 'c1',
    ...overrides,
  })
}

const tablesOf = (items: readonly GameLogItem[]) =>
  items.flatMap((item) => (item.kind === 'table' ? [item] : []))

describe('gameLogItems 표', () => {
  it.each([
    ['품목', SHOP],
    ['글 목록', listing(12)],
    ['글', article(12)],
    ['편지', LETTERS],
  ])('%s은(는) 받은 이벤트를 그대로 지닌 표다', (_name, event) => {
    expect(itemsOf([event])).toEqual([
      { kind: 'table', seq: 0, event, nextNumber: null, here: true, latest: true },
    ])
  })

  it.each([
    ['품목', EMPTY_SHOP],
    ['글 목록', EMPTY_LISTING],
  ])('비어 있는 %s은(는) 줄이다', (_name, event) => {
    expect(itemsOf([event])).toEqual([{ kind: 'line', seq: 0, event }])
  })

  it.each<[LogTab, number]>([
    ['all', 3],
    ['combat', 0],
    ['chat', 0],
  ])('%s 탭에는 표가 %i개다', (tab, count) => {
    expect(tablesOf(itemsOf([SHOP, listing(12), article(12)], { tab }))).toHaveLength(count)
  })

  it('채널 표시를 모두 꺼도 남는다', () => {
    const hidden = new Set(CHAT_STREAM_CHANNELS.map(({ id }) => id))
    expect(tablesOf(itemsOf([SHOP, listing(12), article(12)], { hidden }))).toHaveLength(3)
  })
})

describe('gameLogItems 표의 다음 글', () => {
  it('앞서 받은 목록에서 찾고 글에만 둔다', () => {
    const tables = tablesOf(itemsOf([SHOP, listing(12, 11), article(12), listing(12, 10)]))
    expect(tables.map(({ nextNumber }) => nextNumber)).toEqual([null, null, 11, null])
  })
})

describe('gameLogItems 가장 최근 표', () => {
  it('종류마다 마지막 표만 참이다', () => {
    const tables = tablesOf(
      itemsOf([SHOP, listing(12, 11), article(12), SHOP, article(11), NOTICE]),
    )
    expect(tables.map(({ seq, latest }) => [seq, latest])).toEqual([
      [0, false],
      [1, true],
      [2, false],
      [3, true],
      [4, true],
    ])
  })

  it('뒤에 온 빈 목록은 표가 아니라서 앞의 표가 가장 최근 것이다', () => {
    const tables = tablesOf(itemsOf([SHOP, EMPTY_SHOP, listing(12), EMPTY_LISTING]))
    expect(tables.map(({ latest }) => latest)).toEqual([true, true])
  })
})

describe('lastVisibleSeq 표', () => {
  it('편지도 보이는 항목이다', () => {
    expect(lastVisibleSeq(itemsOf([NOTICE, LETTERS, STATS]), 'c1')).toBe(1)
  })

  it('표는 보이는 항목이다', () => {
    expect(lastVisibleSeq(itemsOf([NOTICE, SHOP, STATS]), 'c1')).toBe(1)
    expect(lastVisibleSeq(itemsOf([NOTICE, listing(12), STATS]), 'c1')).toBe(1)
    expect(lastVisibleSeq(itemsOf([NOTICE, article(12), STATS]), 'c1')).toBe(1)
  })
})
