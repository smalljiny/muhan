import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeFingerEvent } from './describeFingerEvent'

// 사용자정보 결과 문구 — 원문(iconv -f euc-kr legacy/muhan/src/command11.c)을 리터럴로 대조한다.

type Row = { name: string; event: ServerEvent; expected: string }

// 2026-12-21T01:02:03Z — 서울 10:02:03
const SEEN_AT = 1797814923000

const ORIGINAL_ROWS: readonly Row[] = [
  {
    name: 'online without letters (command11.c:452-454·459)',
    event: {
      type: 'finger:result',
      name: '철수',
      race: 8,
      class: 4,
      presence: { kind: 'online' },
      mail: { kind: 'none' },
    },
    expected: `철수 ${' '.repeat(17)}땅귀신족 검사\n현재 접속 중 입니다.\n받은 편지가 없습니다.`,
  },
  {
    name: 'offline with a new letter (command11.c:430-432·466)',
    event: {
      type: 'finger:result',
      name: 'Bob',
      race: 0,
      class: 12,
      presence: { kind: 'offline', lastSeenAt: SEEN_AT },
      mail: { kind: 'arrived', at: 0 },
    },
    expected:
      `Bob ${' '.repeat(18)}Unknown 관리자\n` +
      '마지막 접속시간: Mon Dec 21 10:02:03 2026\n' +
      '새 편지가 도착한 날짜: Thu Jan  1 09:00:00 1970',
  },
  {
    name: 'offline without a record or a mail line (command11.c:440-442)',
    event: {
      type: 'finger:result',
      name: '영희',
      race: 5,
      class: 11,
      presence: { kind: 'offline', lastSeenAt: null },
      mail: null,
    },
    expected: `영희 ${' '.repeat(19)}인간족 운영자\n마지막 접속시간: 기록 없음`,
  },
]

describe('describeFingerEvent', () => {
  it.each(ORIGINAL_ROWS)('$name matches the original text', ({ event, expected }) => {
    expect(describeFingerEvent(event)).toBe(expected)
  })

  it.each(ORIGINAL_ROWS)('$name is delegated from describeEvent', ({ event, expected }) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it('treats epoch zero as a recorded time', () => {
    const text = describeFingerEvent({
      type: 'finger:result',
      name: '철수',
      race: 5,
      class: 4,
      presence: { kind: 'offline', lastSeenAt: 0 },
      mail: null,
    })
    expect(text?.split('\n')[1]).toBe('마지막 접속시간: Thu Jan  1 09:00:00 1970')
  })

  it('returns undefined for other events', () => {
    expect(describeFingerEvent({ type: 'mail:sent' })).toBeUndefined()
  })
})
