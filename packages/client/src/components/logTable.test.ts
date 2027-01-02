import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'

import {
  boardArticleTable,
  boardListingTable,
  nextArticleNumber,
  shopTable,
  type BoardArticleEvent,
  type BoardListingEvent,
  type ShopListEvent,
} from './logTable'

// 로그 표의 내용(web-client-log-tables 스펙 §3.2). 날짜는 고정 epoch ms를 Asia/Seoul로 그려 결정적이다.

// 2026-12-24T00:05:00Z — 서울 2026-12-24 9시 5분
const DEC_24_0905 = Date.UTC(2026, 11, 24, 0, 5)
// 2026-01-02T15:30:00Z — 서울 2026-01-03 0시 30분(날짜가 넘어간다)
const JAN_03_0030 = Date.UTC(2026, 0, 2, 15, 30)

type Entry = BoardListingEvent['entries'][number]

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    number: 12,
    author: '철수',
    postedAt: DEC_24_0905,
    lineCount: 5,
    readnum: 3,
    title: '공지',
    ...overrides,
  }
}

function listing(...entries: Entry[]): BoardListingEvent {
  return { type: 'board:listing', entries }
}

function article(overrides: Partial<Omit<BoardArticleEvent, 'type'>> = {}): BoardArticleEvent {
  return { type: 'board:article', ...entry(), lines: ['안녕'], ...overrides }
}

function shop(...items: ShopListEvent['items']): ShopListEvent {
  return { type: 'shop:list', items }
}

describe('shopTable', () => {
  it('shows the title, the gold and one row per item', () => {
    expect(shopTable(shop({ name: '단검', price: 300, kind: null }), 12480)).toEqual({
      title: '상품들',
      note: '가진 돈 12,480냥',
      rows: [{ name: '단검', kind: null, price: '300냥', affordable: true }],
    })
  })

  it.each([
    ['sharp', '도'],
    ['thrust', '검'],
    ['blunt', '봉'],
    ['pole', '창'],
    ['missile', '궁'],
    ['armor', '방어구'],
    ['potion', '약'],
    ['scroll', '주문서'],
    ['wand', '주문걸린 물건'],
    ['container', '담는 종류'],
    ['key', '열쇠'],
    ['light', '광원'],
    [null, null],
  ] as const)('names the kind %s as %s', (kind, text) => {
    expect(shopTable(shop({ name: '물건', price: 1, kind }), 10).rows[0]?.kind).toBe(text)
  })

  it('groups price digits by three', () => {
    expect(shopTable(shop({ name: '보검', price: 1234567, kind: null }), 0).rows[0]?.price).toBe(
      '1,234,567냥',
    )
  })

  it('marks only items that cost more than the gold as unaffordable', () => {
    const { rows } = shopTable(
      shop(
        { name: '가', price: 99, kind: null },
        { name: '나', price: 100, kind: null },
        { name: '다', price: 101, kind: null },
      ),
      100,
    )
    expect(rows.map((row) => row.affordable)).toEqual([true, true, false])
  })

  it('keeps zero gold apart from unknown gold', () => {
    const table = shopTable(shop({ name: '단검', price: 1, kind: null }), 0)
    expect(table.note).toBe('가진 돈 0냥')
    expect(table.rows[0]?.affordable).toBe(false)
  })

  it('leaves the note empty and every item affordable before stats arrive', () => {
    const table = shopTable(
      shop({ name: '단검', price: 300, kind: null }, { name: '보검', price: 9e9, kind: null }),
      null,
    )
    expect(table.note).toBeNull()
    expect(table.rows.map((row) => row.affordable)).toEqual([true, true])
  })

  it('keeps items with the same name as separate rows in the received order', () => {
    const { rows } = shopTable(
      shop(
        { name: '단검', price: 300, kind: null },
        { name: '갑옷', price: 50, kind: null },
        { name: '단검', price: 300, kind: null },
        { name: '단검', price: 200, kind: null },
      ),
      250,
    )
    expect(rows).toEqual([
      { name: '단검', kind: null, price: '300냥', affordable: false },
      { name: '갑옷', kind: null, price: '50냥', affordable: true },
      { name: '단검', kind: null, price: '300냥', affordable: false },
      { name: '단검', kind: null, price: '200냥', affordable: true },
    ])
  })

  it('has no rows for an empty shop', () => {
    expect(shopTable(shop(), 10).rows).toEqual([])
  })
})

describe('boardListingTable', () => {
  it('shows the title, the count, the rows and the write command', () => {
    expect(boardListingTable(listing(entry(), entry({ number: 11, title: '인사' })))).toEqual({
      title: '게시판',
      note: '글 2개',
      rows: [
        {
          name: '12  공지',
          meta: '12/24 · 5줄 · 조회 3',
          author: '철수',
          deleted: false,
          command: '12 읽어',
        },
        {
          name: '11  인사',
          meta: '12/24 · 5줄 · 조회 3',
          author: '철수',
          deleted: false,
          command: '11 읽어',
        },
      ],
      actions: ['써'],
    })
  })

  it('counts zero posts and keeps the write command', () => {
    expect(boardListingTable(listing())).toEqual({
      title: '게시판',
      note: '글 0개',
      rows: [],
      actions: ['써'],
    })
  })

  it('writes month/day with two digits in Seoul time', () => {
    const { rows } = boardListingTable(listing(entry({ postedAt: JAN_03_0030 })))
    expect(rows[0]?.meta).toBe('01/03 · 5줄 · 조회 3')
  })

  it('groups counts by three digits but not the article number', () => {
    const { rows } = boardListingTable(
      listing(entry({ number: 1234, lineCount: 1000, readnum: 45678 })),
    )
    expect(rows[0]).toMatchObject({
      name: '1234  공지',
      meta: '12/24 · 1,000줄 · 조회 45,678',
      command: '1234 읽어',
    })
  })

  it('writes 삭제됨 instead of the read count for a deleted post', () => {
    const { rows } = boardListingTable(listing(entry({ readnum: -1 }), entry({ readnum: 0 })))
    expect(rows.map(({ meta, deleted }) => ({ meta, deleted }))).toEqual([
      { meta: '12/24 · 5줄 · 삭제됨', deleted: true },
      { meta: '12/24 · 5줄 · 조회 0', deleted: false },
    ])
  })

  it('leaves an empty author empty and shows only the number for an empty title', () => {
    const { rows } = boardListingTable(listing(entry({ author: '', title: '' })))
    expect(rows[0]).toMatchObject({ name: '12', author: '', meta: '12/24 · 5줄 · 조회 3' })
  })
})

describe('boardArticleTable', () => {
  it('shows the title, the note, the lines and both commands', () => {
    const lines = ['안녕', '', '  들여쓰기']
    expect(boardArticleTable(article({ lines }), 11)).toEqual({
      title: '12  공지',
      note: '철수 · 2026년 12월 24일 9시 5분 · 5줄 · 조회 3',
      lines,
      actions: ['11 읽어', '게시판'],
    })
  })

  it('offers only the board when there is no next article', () => {
    expect(boardArticleTable(article(), null).actions).toEqual(['게시판'])
  })

  it('writes the date in Seoul time', () => {
    expect(boardArticleTable(article({ postedAt: JAN_03_0030 }), null).note).toBe(
      '철수 · 2026년 1월 3일 0시 30분 · 5줄 · 조회 3',
    )
  })

  it('writes 삭제됨 instead of the read count for a deleted post', () => {
    expect(boardArticleTable(article({ readnum: -4 }), null).note).toBe(
      '철수 · 2026년 12월 24일 9시 5분 · 5줄 · 삭제됨',
    )
  })

  it('drops the separator of an empty author and shows only the number for an empty title', () => {
    const table = boardArticleTable(article({ author: '', title: '' }), null)
    expect(table.title).toBe('12')
    expect(table.note).toBe('2026년 12월 24일 9시 5분 · 5줄 · 조회 3')
  })

  it('groups counts by three digits but not the article numbers', () => {
    const table = boardArticleTable(
      article({ number: 1235, lineCount: 1000, readnum: 45678 }),
      1234,
    )
    expect(table.title).toBe('1235  공지')
    expect(table.note).toBe('철수 · 2026년 12월 24일 9시 5분 · 1,000줄 · 조회 45,678')
    expect(table.actions).toEqual(['1234 읽어', '게시판'])
  })
})

describe('nextArticleNumber', () => {
  // 모두 같은 방에서 받은 것으로 본다. 방이 다른 경우는 gameLogRows.tableRooms.test.ts가 본다.
  const nextIn = (events: readonly LoggedEvent[], seq: number, number: number) =>
    nextArticleNumber(events, seq, number, new Map())
  const logged = (seq: number, event: ServerEvent): LoggedEvent => ({ seq, event })
  const numbered = (...numbers: number[]): BoardListingEvent =>
    listing(...numbers.map((number) => entry({ number })))

  it('finds the row right below the article', () => {
    const events = [logged(1, numbered(13, 12, 9)), logged(2, article())]
    expect(nextIn(events, 2, 12)).toBe(9)
  })

  it('skips deleted posts', () => {
    const events = [
      logged(
        1,
        listing(
          entry(),
          entry({ number: 11, readnum: -1 }),
          entry({ number: 10, readnum: -3 }),
          entry({ number: 9 }),
        ),
      ),
      logged(2, article()),
    ]
    expect(nextIn(events, 2, 12)).toBe(9)
  })

  it('returns null when every post below is deleted', () => {
    const events = [
      logged(1, listing(entry(), entry({ number: 11, readnum: -1 }))),
      logged(2, article()),
    ]
    expect(nextIn(events, 2, 12)).toBeNull()
  })

  it('finds the next one even when the article itself is deleted', () => {
    const events = [logged(1, listing(entry({ readnum: -1 }), entry({ number: 11 })))]
    expect(nextIn(events, 2, 12)).toBe(11)
  })

  it('uses the latest listing received before the article', () => {
    const events = [
      logged(1, numbered(12, 11)),
      logged(2, numbered(12, 10)),
      logged(3, { type: 'board:posted' }),
      logged(4, article()),
      logged(5, numbered(12, 8)),
    ]
    expect(nextIn(events, 4, 12)).toBe(10)
  })

  it('does not fall back to an older listing when the latest one lacks the article', () => {
    const events = [logged(1, numbered(12, 11)), logged(2, numbered(30, 29)), logged(3, article())]
    expect(nextIn(events, 3, 12)).toBeNull()
  })

  it('returns null without an earlier listing', () => {
    expect(nextIn([], 1, 12)).toBeNull()
    const events = [logged(1, article()), logged(2, numbered(12, 11))]
    expect(nextIn(events, 1, 12)).toBeNull()
  })

  it('returns null for the bottom article', () => {
    const events = [logged(1, numbered(13, 12)), logged(2, article())]
    expect(nextIn(events, 2, 12)).toBeNull()
  })
})
