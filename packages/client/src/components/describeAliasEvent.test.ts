import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeAliasEvent } from './describeAliasEvent'
import { describeEvent } from './describeEvent'

// 줄임말 표 이벤트 문구 — 원본 ply_aliases(alias.c:162-228)의 목록·설정·삭제 출력과 대조한다.
// 기대 문자열은 원문에서 옮긴 리터럴이다(구현 상수로 만들지 않는다). 목록 이름 칸은 `%-14s`(한글 1자 = 2바이트 폭).

type AliasTableEvent = Extract<ServerEvent, { type: 'alias:table' }>

const ENTRIES: AliasTableEvent['entries'] = [
  { name: 'ㄱ', body: '북' },
  { name: 'abcdefghijklmn', body: 'x' },
  { name: '공격', body: '$1 때려' },
]

const ROWS: readonly {
  readonly line: string
  readonly label: string
  readonly event: AliasTableEvent
  readonly expected: string
}[] = [
  {
    line: ':165',
    label: 'empty list',
    event: { type: 'alias:table', reason: 'list', entries: [] },
    expected: '설정된 줄임말이 없습니다.',
  },
  {
    line: ':168',
    label: 'list with header and padded name column',
    event: { type: 'alias:table', reason: 'list', entries: ENTRIES },
    expected: '줄임말:\n  ㄱ            : 북\n  abcdefghijklmn: x\n  공격          : $1 때려',
  },
  {
    line: ':170',
    label: 'single row list',
    event: { type: 'alias:table', reason: 'list', entries: [{ name: '공격', body: '$1 때려' }] },
    expected: '줄임말:\n  공격          : $1 때려',
  },
  {
    line: ':225',
    label: 'set',
    event: { type: 'alias:table', reason: 'set', entries: ENTRIES },
    expected: '줄임말이 설정되었습니다.',
  },
  {
    line: ':187',
    label: 'deleted',
    event: { type: 'alias:table', reason: 'deleted', entries: [] },
    expected: '줄임말이 삭제되었습니다.',
  },
]

describe('describeAliasEvent', () => {
  it.each(ROWS)('alias.c$line renders $label', ({ event, expected }) => {
    expect(describeAliasEvent(event)).toBe(expected)
  })

  it('returns null for the silent sync table', () => {
    expect(describeAliasEvent({ type: 'alias:table', reason: 'sync', entries: ENTRIES })).toBeNull()
  })

  it('returns undefined for other events', () => {
    expect(describeAliasEvent({ type: 'debug:echo:result', text: '퐁' })).toBeUndefined()
  })
})

describe('describeEvent alias delegation', () => {
  it.each(ROWS)('alias.c$line renders $label through describeEvent', ({ event, expected }) => {
    expect(describeEvent(event)).toBe(expected)
  })

  it('returns null for the sync table through describeEvent', () => {
    expect(describeEvent({ type: 'alias:table', reason: 'sync', entries: ENTRIES })).toBeNull()
  })
})
