import type { AliasEntry } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { ALIAS_SEGMENT_INTERVAL_MS, enqueueTyped, takeNext, type QueuedLine } from './commandQueue'

// 명령 대기열 순수 상태(command-aliases Story 8, D11·D12) — 사용자 줄은 차례가 오면 줄임말 검사를 받고,
// 펼친 조각은 다른 대기 사용자 줄보다 앞에 서며 다시 펼치지 않는다.

const typed = (line: string): QueuedLine => ({ line, expanded: false })
const segment = (line: string): QueuedLine => ({ line, expanded: true })

describe('ALIAS_SEGMENT_INTERVAL_MS', () => {
  it('조각 간격은 100ms다(OQ2)', () => {
    expect(ALIAS_SEGMENT_INTERVAL_MS).toBe(100)
  })
})

describe('enqueueTyped', () => {
  it('사용자 줄을 대기열 끝에 붙인다', () => {
    const queue = enqueueTyped([typed('북'), segment('남')], '동')
    expect(queue).toEqual([typed('북'), segment('남'), typed('동')])
  })

  it('원래 대기열을 바꾸지 않는다', () => {
    const original: readonly QueuedLine[] = [typed('북')]
    enqueueTyped(original, '남')
    expect(original).toEqual([typed('북')])
  })
})

describe('takeNext', () => {
  it('빈 대기열이면 실행할 줄이 없다', () => {
    expect(takeNext([], [])).toEqual({ queue: [], run: null })
  })

  it('줄임말과 일치하지 않는 사용자 줄은 그 줄을 실행한다', () => {
    const aliases: AliasEntry[] = [{ name: 'ㅂ', body: '$1 버려' }]
    expect(takeNext([typed('사과 버려'), typed('북')], aliases)).toEqual({
      queue: [typed('북')],
      run: '사과 버려',
    })
  })

  it('일치하는 사용자 줄은 첫 조각을 실행하고 나머지 조각을 대기 사용자 줄 앞에 둔다', () => {
    const aliases: AliasEntry[] = [{ name: 'ㅂ', body: '$1 버려;$2 버려;북' }]
    expect(takeNext([typed('사과 배 ㅂ'), typed('남')], aliases)).toEqual({
      queue: [segment('배 버려'), segment('북'), typed('남')],
      run: '사과 버려',
    })
  })

  it('펼친 조각은 다시 펼치지 않는다(D11)', () => {
    const aliases: AliasEntry[] = [
      { name: 'a', body: 'b' },
      { name: 'b', body: '북' },
    ]
    const first = takeNext([typed('a')], aliases)
    expect(first).toEqual({ queue: [], run: 'b' })
    expect(takeNext(first.queue, aliases)).toEqual({ queue: [], run: null })
  })

  it('대기열의 펼친 조각은 줄임말 이름과 같아도 그대로 실행한다', () => {
    const aliases: AliasEntry[] = [{ name: 'b', body: '북' }]
    expect(takeNext([segment('b')], aliases)).toEqual({ queue: [], run: 'b' })
  })

  it('자기참조 줄임말도 한 번만 펼친다', () => {
    const aliases: AliasEntry[] = [{ name: 'a', body: 'a;a' }]
    const first = takeNext([typed('a')], aliases)
    expect(first).toEqual({ queue: [segment('a')], run: 'a' })
    const second = takeNext(first.queue, aliases)
    expect(second).toEqual({ queue: [], run: 'a' })
  })

  it('`!`로 시작하는 사용자 줄은 펼치지 않는다', () => {
    const aliases: AliasEntry[] = [{ name: '!a', body: '북' }]
    expect(takeNext([typed('!a')], aliases)).toEqual({ queue: [], run: '!a' })
  })

  it('조각이 0개인 줄임말은 사용자 줄만 소비하고 실행하지 않는다', () => {
    const aliases: AliasEntry[] = [{ name: 'x', body: ';' }]
    expect(takeNext([typed('x'), typed('북')], aliases)).toEqual({
      queue: [typed('북')],
      run: null,
    })
  })

  it('호출 시점의 줄임말 표로 검사한다', () => {
    const queue = enqueueTyped([], 'ㄱ')
    expect(takeNext(queue, []).run).toBe('ㄱ')
    expect(takeNext(queue, [{ name: 'ㄱ', body: '북' }]).run).toBe('북')
  })
})
