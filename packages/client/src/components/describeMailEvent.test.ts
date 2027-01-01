import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeMailEvent, formatCtime } from './describeMailEvent'

// 우편 이벤트 문구 — 원문(iconv -f euc-kr legacy/muhan/src/post.c·player.c)을 리터럴로 대조한다.
// ctime 형식(`Www Mmm dd hh:mm:ss yyyy`)은 Asia/Seoul로 쓴다. 원본은 ctime 끝 줄바꿈을 지운다(post.c:104
// `datestr[strlen(datestr)-1] = 0`).

type Row = { line: string; event: ServerEvent; expected: string | null }

const ORIGINAL_ROWS: readonly Row[] = [
  // post.c:60의 쓰기 안내는 글쓰기 칸이 대신한다.
  {
    line: 'post.c:60',
    event: { type: 'mail:composing', recipient: '철수' },
    expected: null,
  },
  { line: 'post.c:93', event: { type: 'mail:sent' }, expected: '편지를 보냈습니다.' },
  { line: 'post.c:189', event: { type: 'mail:deleted' }, expected: '편지가 삭제되었습니다.' },
  {
    line: 'player.c:253',
    event: { type: 'mail:waiting' },
    expected: '*** 우체국에 편지가 와있습니다.',
  },
  // 받은 편지는 표로 그린다.
  {
    line: 'post.c:155-161',
    event: {
      type: 'mail:letters',
      letters: [{ id: 'l1', sender: '철수', sentAt: 1797814923000, lines: ['안녕'] }],
    },
    expected: null,
  },
]

describe('describeMailEvent', () => {
  it.each(ORIGINAL_ROWS)('$line $event.type matches the original text', ({ event, expected }) => {
    expect(describeMailEvent(event)).toBe(expected)
  })

  it.each(ORIGINAL_ROWS)(
    '$line describeEvent delegates to the same text',
    ({ event, expected }) => {
      expect(describeEvent(event)).toBe(expected)
    },
  )

  it('returns undefined for non-mail events', () => {
    expect(describeMailEvent({ type: 'character:stats' } as unknown as ServerEvent)).toBeUndefined()
    expect(describeMailEvent({ type: 'alias:table', reason: 'list', entries: [] })).toBeUndefined()
  })
})

describe('formatCtime', () => {
  it('pads a single-digit day with a space', () => {
    // 2026-12-01T03:04:05Z — 서울 Tue Dec  1 12:04:05
    expect(formatCtime(1796094245000)).toBe('Tue Dec  1 12:04:05 2026')
  })

  it('writes midnight as 00:00:00 and rolls the day and weekday over from UTC 15:00', () => {
    // 2026-11-30T15:00:00Z — 서울 다음 날 0시
    expect(formatCtime(1796050800000)).toBe('Tue Dec  1 00:00:00 2026')
  })

  it('rolls the year over at Seoul midnight', () => {
    // 2026-12-31T15:00:00Z — 서울 2027-01-01 0시
    expect(formatCtime(1798729200000)).toBe('Fri Jan  1 00:00:00 2027')
  })

  it('keeps a two-digit day without padding', () => {
    // 2026-12-21T14:59:59Z — 서울 23:59:59
    expect(formatCtime(1797865199000)).toBe('Mon Dec 21 23:59:59 2026')
  })
})
