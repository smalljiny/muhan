import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createDeadline } from './deadline.js'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

it('rearm에 준 시간으로 재고, 주지 않으면 기본 시간으로 돌아온다', () => {
  const close = vi.fn()
  const deadline = createDeadline({ close }, { deadlineMs: 1_000 })

  deadline.rearm()
  deadline.rearm(5_000)
  vi.advanceTimersByTime(4_999)
  expect(close).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(close).toHaveBeenCalledTimes(1)

  deadline.rearm()
  vi.advanceTimersByTime(1_000)
  expect(close).toHaveBeenCalledTimes(2)
})
