import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeBoardEvent } from './describeBoardEvent'
import { describeEvent } from './describeEvent'
import {
  boardArticleTable,
  boardListingTable,
  type BoardArticleEvent,
  type BoardListingEvent,
} from './logTable'

// 게시판 이벤트 문구(room-bulletin-boards 계획 Story 9 T9.2, 스펙 §1.1.1·§3.6·D12) — 원문(iconv -f euc-kr
// legacy/muhan/src/board.c)을 리터럴로 대조한다. 날짜는 고정 epoch ms를 Asia/Seoul로 그려 결정적이다.
// 글 목록과 글은 문구 대신 표(logTable)로 그리므로, 원문의 칸에 있던 값이 표에 그대로 있는지 본다.
// 원문 `19%d년`(board.c:369) 결함은 옮기지 않고 네 자리 연도를 쓴다(D12).

// 2026-12-21T00:05:00Z — 서울 2026-12-21 9시 5분
const DEC_21_0905 = 1797811500000
// 2026-01-02T15:30:00Z — 서울 2026-01-03 0시 30분(날짜가 넘어간다)
const JAN_03_0030 = 1767367800000
// 2026-12-31T15:00:00Z — 서울 2027-01-01 0시 0분(연도가 넘어간다)
const NEW_YEAR_2027 = 1798729200000

type Row = { line: string; event: ServerEvent; expected: string | null }

type Entry = BoardListingEvent['entries'][number]

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    number: 2,
    author: '철수',
    postedAt: DEC_21_0905,
    lineCount: 3,
    readnum: 0,
    title: '공지',
    ...overrides,
  }
}

function listing(entries: Entry[]): BoardListingEvent {
  return { type: 'board:listing', entries }
}

const ORIGINAL_ROWS: readonly Row[] = [
  // board.c:124-129
  { line: 'board.c:124-129', event: listing([]), expected: '등록된 게시물이 없습니다.' },
  {
    // board.c:141-161 — 글이 있는 목록은 표다
    line: 'board.c:141-161',
    event: listing([entry()]),
    expected: null,
  },
  // board.c:249의 제목 프롬프트는 글쓰기 칸의 제목 칸이 대신한다.
  { line: 'board.c:249', event: { type: 'board:composing' }, expected: null },
  // board.c:309
  { line: 'board.c:309', event: { type: 'board:posted' }, expected: '게시물이 등록되었습니다.' },
  // board.c:448
  {
    line: 'board.c:448',
    event: { type: 'board:deleted', restored: false },
    expected: '게시물이 삭제되었습니다.',
  },
  // board.c:451
  {
    line: 'board.c:451',
    event: { type: 'board:deleted', restored: true },
    expected: '삭제된 게시물을 복구하였습니다.',
  },
  // board.c:106
  {
    line: 'board.c:106',
    event: { type: 'board:observed', actor: '영희', action: 'list' },
    expected: '영희님이 게시판을 봅니다.',
  },
  // board.c:219
  {
    line: 'board.c:219',
    event: { type: 'board:observed', actor: '영희', action: 'write' },
    expected: '영희님이 게시판에 글을 씁니다.',
  },
  // board.c:365
  {
    line: 'board.c:365',
    event: { type: 'board:observed', actor: '영희', action: 'read' },
    expected: '영희님이 게시판의 글을 읽습니다.',
  },
  {
    // board.c:367-374 — 글은 표다
    line: 'board.c:367-374',
    event: { type: 'board:article', ...entry(), lines: ['안녕', '', '  들여쓰기'] },
    expected: null,
  },
]

function article(overrides: Partial<BoardArticleEvent> = {}): BoardArticleEvent {
  return { type: 'board:article', ...entry(), lines: [], ...overrides }
}

/** 목록 표의 한 줄 — 이름(번호와 제목), 보조(날짜·줄 수·조회), 올린이. */
function listingRow(overrides: Partial<Entry>): readonly (string | undefined)[] {
  const row = boardListingTable(listing([entry(overrides)])).rows[0]
  return [row?.name, row?.meta, row?.author]
}

const articleNote = (postedAt: number): string =>
  boardArticleTable(article({ postedAt }), null).note

describe('describeBoardEvent', () => {
  it.each(ORIGINAL_ROWS)('$line $event.type matches the original text', ({ event, expected }) => {
    expect(describeBoardEvent(event)).toBe(expected)
  })

  it.each(ORIGINAL_ROWS)(
    '$line describeEvent delegates to the same text',
    ({ event, expected }) => {
      expect(describeEvent(event)).toBe(expected)
    },
  )

  describe('listing rows (board.c:156-159)', () => {
    it('carries every column of the original row', () => {
      expect(listingRow({})).toEqual(['2  공지', '12/21 · 3줄 · 조회 0', '철수'])
    })

    it('marks a negative readnum as deleted (deleted rows shown to DMs)', () => {
      expect(listingRow({ readnum: -2 })).toEqual(['2  공지', '12/21 · 3줄 · 삭제됨', '철수'])
    })

    it('does not pad the author and title', () => {
      expect(listingRow({ author: 'Kim', title: 'Hello 세계' })).toEqual([
        '2  Hello 세계',
        '12/21 · 3줄 · 조회 0',
        'Kim',
      ])
    })

    it('does not cut a field that is wider than its original column', () => {
      expect(listingRow({ author: '가'.repeat(7), number: 123456, lineCount: 100 })).toEqual([
        '123456  공지',
        '12/21 · 100줄 · 조회 0',
        '가'.repeat(7),
      ])
    })

    it('writes month/day with two digits in Seoul time', () => {
      expect(listingRow({ postedAt: JAN_03_0030 })[1]).toBe('01/03 · 3줄 · 조회 0')
    })

    it('lists rows in the given (newest first) order', () => {
      const { rows } = boardListingTable(listing([entry({ number: 3 }), entry({ number: 2 })]))
      expect(rows.map(({ command }) => command)).toEqual(['3 읽어', '2 읽어'])
    })
  })

  describe('article (board.c:367-386)', () => {
    it('carries the header values and keeps the body lines', () => {
      const lines = ['안녕', '', '  들여쓰기']
      expect(boardArticleTable(article({ lines }), null)).toMatchObject({
        title: '2  공지',
        note: '철수 · 2026년 12월 21일 9시 5분 · 3줄 · 조회 0',
        lines,
      })
    })
  })

  describe('article date (D12, four-digit year)', () => {
    it('rolls the day over at Seoul midnight', () => {
      expect(articleNote(JAN_03_0030)).toBe('철수 · 2026년 1월 3일 0시 30분 · 3줄 · 조회 0')
    })

    it('rolls the year over at Seoul midnight', () => {
      expect(articleNote(NEW_YEAR_2027)).toBe('철수 · 2027년 1월 1일 0시 0분 · 3줄 · 조회 0')
    })
  })

  it('returns undefined for non-board events', () => {
    expect(describeBoardEvent({ type: 'mail:sent' })).toBeUndefined()
    expect(describeBoardEvent({ type: 'alias:table', reason: 'list', entries: [] })).toBeUndefined()
  })
})
