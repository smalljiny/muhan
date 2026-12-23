import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'

import { useCommandHistory } from './useCommandHistory'

it('한 이벤트 안에서 연달아 기억해도 앞선 것을 잃지 않고 remember 참조는 그대로다', () => {
  const { result } = renderHook(() => useCommandHistory())
  const { remember } = result.current
  expect(result.current.entries).toEqual([])

  act(() => {
    remember('북')
    remember('남')
  })

  expect(result.current.entries).toEqual(['북', '남'])
  expect(result.current.remember).toBe(remember)
})
