import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeMailEvent } from './describeMailEvent'

// 우편 이벤트 문구 — 원문(iconv -f euc-kr legacy/muhan/src/post.c·player.c)을 리터럴로 대조한다.
// 편지 머리의 날짜는 ctime 형식(`Www Mmm dd hh:mm:ss yyyy`)을 Asia/Seoul로 쓴다. 원본은 ctime 끝
// 줄바꿈을 지운다(post.c:104 `datestr[strlen(datestr)-1] = 0`).

type Row = { line: string; event: ServerEvent; expected: string }

const ORIGINAL_ROWS: readonly Row[] = [
  {
    line: 'post.c:60',
    event: { type: 'mail:composing', recipient: '철수' },
    expected:
      '편지 내용을 입력하십시요. 문장처음에 [.]을 치시면 편지쓰기를 종료합니다.\n각 행은 80자를 넘길 수 없습니다.',
  },
  { line: 'post.c:93', event: { type: 'mail:sent' }, expected: '편지를 보냈습니다.' },
  { line: 'post.c:189', event: { type: 'mail:deleted' }, expected: '편지가 삭제되었습니다.' },
  {
    line: 'player.c:253',
    event: { type: 'mail:waiting' },
    expected: '*** 우체국에 편지가 와있습니다.',
  },
  {
    line: 'post.c:97-108',
    event: {
      type: 'mail:letters',
      // 2026-12-21T01:02:03Z — 서울 10:02:03
      letters: [{ sender: '철수', sentAt: 1797814923000, lines: ['안녕', '', '  들여쓰기'] }],
    },
    expected: '---\n철수 (Mon Dec 21 10:02:03 2026)님에게서의 편지:\n\n안녕\n\n  들여쓰기',
  },
  {
    line: 'post.c:155-161',
    event: {
      type: 'mail:letters',
      letters: [
        // 2026-12-21T01:02:03Z
        { sender: '철수', sentAt: 1797814923000, lines: ['줄1'] },
        // 2026-12-21T02:00:00Z — 서울 11:00:00
        { sender: '영희', sentAt: 1797818400000, lines: ['줄2'] },
      ],
    },
    expected:
      '---\n철수 (Mon Dec 21 10:02:03 2026)님에게서의 편지:\n\n줄1\n\n' +
      '---\n영희 (Mon Dec 21 11:00:00 2026)님에게서의 편지:\n\n줄2',
  },
]

function headerOf(sentAt: number): string {
  const text = describeMailEvent({
    type: 'mail:letters',
    letters: [{ sender: 'A', sentAt, lines: ['x'] }],
  })
  return text?.split('\n')[1] ?? ''
}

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

  describe('ctime header date', () => {
    it('pads a single-digit day with a space', () => {
      // 2026-12-01T03:04:05Z — 서울 Tue Dec  1 12:04:05
      expect(headerOf(1796094245000)).toBe('A (Tue Dec  1 12:04:05 2026)님에게서의 편지:')
    })

    it('writes midnight as 00:00:00 and rolls the day and weekday over from UTC 15:00', () => {
      // 2026-11-30T15:00:00Z — 서울 다음 날 0시
      expect(headerOf(1796050800000)).toBe('A (Tue Dec  1 00:00:00 2026)님에게서의 편지:')
    })

    it('rolls the year over at Seoul midnight', () => {
      // 2026-12-31T15:00:00Z — 서울 2027-01-01 0시
      expect(headerOf(1798729200000)).toBe('A (Fri Jan  1 00:00:00 2027)님에게서의 편지:')
    })

    it('keeps a two-digit day without padding', () => {
      // 2026-12-21T14:59:59Z — 서울 23:59:59
      expect(headerOf(1797865199000)).toBe('A (Mon Dec 21 23:59:59 2026)님에게서의 편지:')
    })
  })

  it('returns undefined for non-mail events', () => {
    expect(describeMailEvent({ type: 'character:stats' } as unknown as ServerEvent)).toBeUndefined()
    expect(describeMailEvent({ type: 'alias:table', reason: 'list', entries: [] })).toBeUndefined()
  })
})
