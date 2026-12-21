// 줄임말 표 상태 전이 — aliasesFromTable이 alias:table의 entries와 같은 값의 새 배열을 돌려주는지 검증한다.
import { describe, it, expect } from 'vitest'
import type { ServerEvent } from 'shared'
import { aliasesFromTable } from './aliasState.js'

type AliasTableEvent = Extract<ServerEvent, { type: 'alias:table' }>

describe('aliasesFromTable', () => {
  it('returns a new array equal to the table entries', () => {
    const event: AliasTableEvent = {
      type: 'alias:table',
      reason: 'list',
      entries: [
        { name: 'ㄱ', body: '북' },
        { name: '공격', body: '$1 때려' },
      ],
    }
    const result = aliasesFromTable(event)
    expect(result).toEqual([
      { name: 'ㄱ', body: '북' },
      { name: '공격', body: '$1 때려' },
    ])
    expect(result).not.toBe(event.entries)
  })

  it('returns an empty array for an empty table', () => {
    expect(aliasesFromTable({ type: 'alias:table', reason: 'deleted', entries: [] })).toEqual([])
  })
})
