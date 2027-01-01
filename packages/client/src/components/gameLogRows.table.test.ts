import type { FamilyListingView, ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { describeEvent } from './describeEvent'
import {
  gameLogItems,
  lastVisibleSeq,
  newItemCount,
  type GameLogItem,
  type GameLogView,
} from './gameLogRows'
import { logCategoryOf, type LogTab } from './logCategory'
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

const SHOP: ShopListEvent = { type: 'shop:list', items: [{ name: '단검', price: 30, kind: null }] }
const LETTERS: MailLettersEvent = {
  type: 'mail:letters',
  letters: [{ id: 'l1', sender: '나래', sentAt: 0, lines: ['안녕'] }],
}
const GROUP = SERVER_EVENT_SAMPLES['group:members']
const family = (view: FamilyListingView): ServerEvent => ({ type: 'family:listing', view })
const ONLINE = { kind: 'online', family: '낭인', status: 'member' } as const
const FAMILIES = [{ name: '낭인', boss: '철수', bossOnline: true }]
const FAMILY_TABLES: readonly [string, ServerEvent][] = [
  ['패거리누구', family({ ...ONLINE, people: [{ name: '철수', applicant: false }] })],
  ['패거리원', family({ kind: 'roster', family: '낭인', members: [{ name: '철수', class: 4 }] })],
  ['모든패거리', family({ kind: 'all', families: [{ name: '낭인', boss: null }] })],
  ['가입 목록', { type: 'family:composing', step: 'join', families: FAMILIES }],
]
const FAMILY_LINES: readonly [string, ServerEvent][] = [
  ['빈 패거리누구', family({ ...ONLINE, people: [] })],
  ['빈 패거리원', family({ kind: 'roster', family: '낭인', members: [] })],
  ['빈 모든패거리', family({ kind: 'all', families: [] })],
  ['빈 가입 목록', { type: 'family:composing', step: 'join', families: [] }],
  ['다른 사람의 소속', family({ ...ONLINE, kind: 'whois', name: '영희' })],
  ['탈퇴 확인', { type: 'family:composing', step: 'leave' }],
  ['공지 쓰기', { type: 'family:composing', step: 'news' }],
]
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
    ['그룹원 목록', GROUP],
    ...FAMILY_TABLES,
  ])('%s은(는) 받은 이벤트를 그대로 지닌 표다', (_name, event) => {
    const items = itemsOf([event])
    expect(items).toEqual([
      { kind: 'table', seq: 0, event, nextNumber: null, here: true, latest: true },
    ])
    // 참조가 바뀌면 표의 메모가 풀린다.
    expect(tablesOf(items)[0]?.event).toBe(event)
  })

  it.each([
    ['품목', EMPTY_SHOP],
    ['글 목록', EMPTY_LISTING],
  ])('비어 있는 %s은(는) 줄이다', (_name, event) => {
    expect(itemsOf([event])).toEqual([{ kind: 'line', seq: 0, event }])
  })

  it.each(FAMILY_LINES)('%s은(는) 글이 있는 줄이다', (_name, event) => {
    expect(itemsOf([event])).toEqual([{ kind: 'line', seq: 0, event }])
    expect(describeEvent(event)).not.toBeNull()
  })

  // 표와 글이 함께 나오거나 둘 다 빠지지 않는다.
  it.each(FAMILY_TABLES)('%s의 표에는 따로 줄이 없다', (_name, event) => {
    expect(describeEvent(event)).toBeNull()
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

// 그룹과 패거리의 목록은 줄이던 때와 같은 자리에 보인다.
describe.each([['그룹원', GROUP], ...FAMILY_TABLES] as const)(
  '%s 표의 분류와 새 글',
  (_name, event) => {
    it('알림이고 전체 탭에만 있다', () => {
      expect(logCategoryOf(event, 'c1')).toEqual({ label: '알림', tab: 'all', tone: 'notice' })
      expect(itemsOf([event], { tab: 'all' })).toHaveLength(1)
      expect(itemsOf([event], { tab: 'combat' })).toEqual([])
      expect(itemsOf([event], { tab: 'chat' })).toEqual([])
    })

    it('표 하나를 새 글 하나로 센다', () => {
      const items = itemsOf([NOTICE, event])
      expect(newItemCount(items, 0, 'c1')).toBe(1)
      expect(lastVisibleSeq(items, 'c1')).toBe(1)
    })
  },
)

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
