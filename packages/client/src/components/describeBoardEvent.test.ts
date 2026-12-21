import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeBoardEvent } from './describeBoardEvent'
import { describeEvent } from './describeEvent'

// 게시판 이벤트 문구(room-bulletin-boards 계획 Story 9 T9.2, 스펙 §1.1.1·§3.6·D12) — 원문(iconv -f euc-kr
// legacy/muhan/src/board.c)을 리터럴로 대조한다. 날짜는 고정 epoch ms를 Asia/Seoul로 그려 결정적이다.
// 원문 `19%d년`(board.c:369) 결함은 옮기지 않고 네 자리 연도를 쓴다(D12).

// 2026-12-21T00:05:00Z — 서울 2026-12-21 9시 5분
const DEC_21_0905 = 1797811500000
// 2026-01-02T15:30:00Z — 서울 2026-01-03 0시 30분(날짜가 넘어간다)
const JAN_03_0030 = 1767367800000
// 2026-12-31T15:00:00Z — 서울 2027-01-01 0시 0분(연도가 넘어간다)
const NEW_YEAR_2027 = 1798729200000

const HEADER = ' 번호 올린이       날짜  줄수 조회 제목'
const RULE_75 = '-'.repeat(75)
const RULE_63 = '-'.repeat(63)

type Row = { line: string; event: ServerEvent; expected: string }

function entry(overrides: Partial<Record<string, unknown>> = {}) {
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

function listing(entries: ReturnType<typeof entry>[]): ServerEvent {
  return { type: 'board:listing', entries } as ServerEvent
}

const ORIGINAL_ROWS: readonly Row[] = [
  // board.c:124-129
  { line: 'board.c:124-129', event: listing([]), expected: '등록된 게시물이 없습니다.' },
  {
    // board.c:141-161 — " %4d %-12s %02d/%02d %4d %4d %-40s"
    line: 'board.c:141-161',
    event: listing([entry()]),
    expected: `${HEADER}\n${RULE_75}\n    2 철수         12/21    3    0 공지${' '.repeat(36)}`,
  },
  // board.c:249
  { line: 'board.c:249', event: { type: 'board:composing' }, expected: '제목: ' },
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
    // board.c:367-374 — 머리 세 줄 뒤 본문(view_file, :385-386)
    line: 'board.c:367-374',
    event: { type: 'board:article', ...entry(), lines: ['안녕', '', '  들여쓰기'] } as ServerEvent,
    expected:
      '번호: 2  올린이: 철수  제목: 공지\n' +
      '올린날: 2026년 12월 21일 9시 5분  총줄수: 3  읽은횟수: 0\n' +
      `${RULE_63}\n안녕\n\n  들여쓰기`,
  },
]

function listingRow(overrides: Partial<Record<string, unknown>>): string {
  const text = describeBoardEvent(listing([entry(overrides)])) ?? ''
  return text.split('\n')[2] ?? ''
}

function articleDate(postedAt: number): string {
  const text =
    describeBoardEvent({
      type: 'board:article',
      ...entry({ postedAt }),
      lines: [],
    } as ServerEvent) ?? ''
  return text.split('\n')[1] ?? ''
}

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
    it('keeps a negative readnum as is (deleted rows shown to DMs)', () => {
      expect(listingRow({ readnum: -2 })).toBe(
        `    2 철수         12/21    3   -2 공지${' '.repeat(36)}`,
      )
    })

    it('pads the author and title by original byte width (Hangul = 2)', () => {
      expect(listingRow({ author: 'Kim', title: 'Hello 세계' })).toBe(
        `    2 Kim          12/21    3    0 Hello 세계${' '.repeat(30)}`,
      )
    })

    it('does not cut a field that is wider than its column', () => {
      expect(listingRow({ author: '가'.repeat(7), number: 123456, lineCount: 100 })).toBe(
        ` 123456 ${'가'.repeat(7)} 12/21  100    0 공지${' '.repeat(36)}`,
      )
    })

    it('writes month/day with two digits in Seoul time', () => {
      expect(listingRow({ postedAt: JAN_03_0030 })).toBe(
        `    2 철수         01/03    3    0 공지${' '.repeat(36)}`,
      )
    })

    it('lists rows in the given (newest first) order', () => {
      const text = describeBoardEvent(listing([entry({ number: 3 }), entry({ number: 2 })])) ?? ''
      const rows = text.split('\n').slice(2)
      expect(rows.map((row) => row.slice(0, 5))).toEqual(['    3', '    2'])
    })
  })

  describe('article date (D12, four-digit year)', () => {
    it('rolls the day over at Seoul midnight', () => {
      expect(articleDate(JAN_03_0030)).toBe(
        '올린날: 2026년 1월 3일 0시 30분  총줄수: 3  읽은횟수: 0',
      )
    })

    it('rolls the year over at Seoul midnight', () => {
      expect(articleDate(NEW_YEAR_2027)).toBe(
        '올린날: 2027년 1월 1일 0시 0분  총줄수: 3  읽은횟수: 0',
      )
    })
  })

  it('returns undefined for non-board events', () => {
    expect(describeBoardEvent({ type: 'mail:sent' })).toBeUndefined()
    expect(describeBoardEvent({ type: 'alias:table', reason: 'list', entries: [] })).toBeUndefined()
  })
})
