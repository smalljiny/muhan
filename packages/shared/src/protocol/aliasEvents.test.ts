import { describe, it, expect } from 'vitest'
import { aliasTableEventSchema } from '../index.js'

/**
 * 줄임말 표 이벤트(command-aliases 스펙 §3.2·D4). 표 전체를 늘 싣는 상태 이벤트라 strict이고
 * correlationId를 받지 않는다.
 */

const parses = (event: unknown) => aliasTableEventSchema.safeParse(event).success
const entry = (i: number) => ({ name: `a${i}`, body: '공' })
const table = (entries: unknown[], reason = 'list') => ({ type: 'alias:table', reason, entries })

describe('alias:table', () => {
  it.each(['sync', 'list', 'set', 'deleted'])('reason %s를 통과시킨다', (reason) => {
    expect(parses(table([entry(1)], reason))).toBe(true)
  })

  it('모르는 reason을 거부한다', () => {
    expect(parses(table([], 'cleared'))).toBe(false)
  })

  it('entries 50개를 통과시킨다', () => {
    expect(parses(table(Array.from({ length: 50 }, (_, i) => entry(i))))).toBe(true)
  })

  it('entries 51개를 거부한다', () => {
    expect(parses(table(Array.from({ length: 51 }, (_, i) => entry(i))))).toBe(false)
  })

  it('엔트리의 모르는 키를 거부한다', () => {
    expect(parses(table([{ name: 'a', body: '공', extra: 1 }]))).toBe(false)
  })

  it('엔트리 이름 한글 8자를 거부한다', () => {
    expect(parses(table([{ name: '가나다라마바사아', body: '공' }]))).toBe(false)
  })

  it('correlationId 키를 거부한다', () => {
    expect(parses({ ...table([]), correlationId: 'c1' })).toBe(false)
  })
})
