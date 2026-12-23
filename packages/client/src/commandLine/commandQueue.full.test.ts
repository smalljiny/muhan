import { ALIAS_SEGMENT_MAX, type AliasEntry } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import {
  COMMAND_QUEUE_FULL_TEXT,
  COMMAND_QUEUE_TYPED_MAX,
  enqueueTyped,
  isTypedQueueFull,
  takeNext,
  type QueuedLine,
} from './commandQueue'

// 명령 대기열의 상한(alias-followups 스펙 §3.1, D1) — 기다리는 사용자 줄만 세고 펼친 조각은 세지 않는다.

const LONGEST: AliasEntry[] = [{ name: 'ㄱ', body: Array(ALIAS_SEGMENT_MAX).fill('x').join(';') }]

const typed = (count: number): QueuedLine[] =>
  Array.from({ length: count }, () => ({ line: 'ㄱ', expanded: false }))
const segments = (count: number): QueuedLine[] =>
  Array.from({ length: count }, () => ({ line: 'x', expanded: true }))

describe('대기열 상한 상수', () => {
  it('사용자 줄은 스무 개까지고 문구는 스펙 그대로다', () => {
    expect(COMMAND_QUEUE_TYPED_MAX).toBe(20)
    expect(COMMAND_QUEUE_FULL_TEXT).toBe('기다리는 명령이 너무 많습니다. 잠시 후 다시 하세요.')
  })
})

describe('isTypedQueueFull', () => {
  it.each([
    [0, false],
    [19, false],
    [20, true],
    [21, true],
  ])('사용자 줄 %i개면 %s', (count, full) => {
    expect(isTypedQueueFull(typed(count))).toBe(full)
  })

  it('펼친 조각은 세지 않는다', () => {
    expect(isTypedQueueFull(segments(63))).toBe(false)
    expect(isTypedQueueFull([...segments(63), ...typed(19)])).toBe(false)
    expect(isTypedQueueFull([...segments(63), ...typed(20)])).toBe(true)
  })

  it('자리가 날 때마다 가장 긴 줄임말로 채워도 대기열은 20 + 63칸을 넘지 않는다', () => {
    let queue: readonly QueuedLine[] = []
    let longest = 0
    for (let step = 0; step < ALIAS_SEGMENT_MAX * 3; step += 1) {
      while (!isTypedQueueFull(queue)) queue = enqueueTyped(queue, 'ㄱ')
      longest = Math.max(longest, queue.length)
      queue = takeNext(queue, LONGEST).queue
    }
    expect(longest).toBe(20 + 63)
  })
})
