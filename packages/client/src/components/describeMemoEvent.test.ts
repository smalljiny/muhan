import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeMemoEvent } from './describeMemoEvent'

// 메모 이벤트 문구 — 원문(iconv -f euc-kr legacy/muhan/src/command12.c)을 리터럴로 대조한다.
// 머리줄 끝 공백과 본문줄 접두의 끝 공백도 원문의 일부다.

type Row = { name: string; event: ServerEvent; expected: string }

const ORIGINAL_ROWS: readonly Row[] = [
  {
    name: 'written (command12.c:147)',
    event: { type: 'memo:written' },
    expected: '메모를 남겼습니다.',
  },
  {
    name: 'one delivered memo (command12.c:135-145)',
    event: {
      type: 'memo:delivered',
      // 2026-12-21T01:02:03Z — 서울 10:02:03
      memos: [{ sender: '철수', sentAt: 1797814923000, text: '안녕' }],
    },
    expected: 'Mon Dec 21 10:02:03 2026 에 [철수] 님이 남기신 메모 : \n>>>>> 안녕',
  },
  {
    name: 'two delivered memos without a blank line between them',
    event: {
      type: 'memo:delivered',
      memos: [
        { sender: '철수', sentAt: 1797814923000, text: '안녕' },
        // 2026-12-21T02:00:00Z — 서울 11:00:00
        { sender: '영희', sentAt: 1797818400000, text: '잘 가' },
      ],
    },
    expected:
      'Mon Dec 21 10:02:03 2026 에 [철수] 님이 남기신 메모 : \n>>>>> 안녕\n' +
      'Mon Dec 21 11:00:00 2026 에 [영희] 님이 남기신 메모 : \n>>>>> 잘 가',
  },
]

/** 메모 한 건을 그린 줄 목록. */
function linesOf(memo: { sender: string; sentAt: number; text: string }): string[] {
  return describeMemoEvent({ type: 'memo:delivered', memos: [memo] })?.split('\n') ?? []
}

describe('describeMemoEvent', () => {
  it.each(ORIGINAL_ROWS)('$name matches the original text', ({ event, expected }) => {
    expect(describeMemoEvent(event)).toBe(expected)
  })

  it.each(ORIGINAL_ROWS)('$name is delegated from describeEvent', ({ event, expected }) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it('keeps the body prefix for an empty body', () => {
    expect(linesOf({ sender: '철수', sentAt: 0, text: '' })[1]).toBe('>>>>> ')
  })

  it('does not interpret replacement patterns and writes epoch zero in Seoul time', () => {
    expect(linesOf({ sender: "$&$1$'", sentAt: 0, text: 'x' })[0]).toBe(
      "Thu Jan  1 09:00:00 1970 에 [$&$1$'] 님이 남기신 메모 : ",
    )
  })

  it('returns undefined for non-memo events', () => {
    expect(describeMemoEvent({ type: 'mail:sent' })).toBeUndefined()
  })
})
