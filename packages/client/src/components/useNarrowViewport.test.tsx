import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubViewport } from '../test/viewport.testutil'
import { useNarrowViewport, useTouchLayout } from './useNarrowViewport'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useNarrowViewport', () => {
  it.each([
    [390, true],
    [1080, true],
    [1081, false],
    [1440, false],
  ])('폭 %ipx이면 %s다', (width, expected) => {
    stubViewport(width)

    expect(renderHook(() => useNarrowViewport()).result.current).toBe(expected)
  })

  it('폭이 바뀌면 다시 알리고, 사라지면 구독을 끝낸다', () => {
    const viewport = stubViewport(1440)
    const { result, unmount } = renderHook(() => useNarrowViewport())

    viewport.resize(800)
    expect(result.current).toBe(true)
    viewport.resize(1200)
    expect(result.current).toBe(false)

    expect(viewport.listenerCount()).toBe(1)
    unmount()
    expect(viewport.listenerCount()).toBe(0)
  })

  it('matchMedia가 없으면 넓은 화면으로 본다', () => {
    expect(renderHook(() => useNarrowViewport()).result.current).toBe(false)
  })
})

describe('useTouchLayout', () => {
  it.each([
    [390, '손가락', true],
    [390, '마우스', false],
    [1080, '손가락', true],
    [1081, '손가락', false],
  ] as const)('폭 %ipx이고 주된 입력이 %s이면 %s다', (width, pointer, expected) => {
    stubViewport(width, { coarse: pointer === '손가락' })

    expect(renderHook(() => useTouchLayout()).result.current).toBe(expected)
  })

  it('폭이나 주된 입력이 바뀌면 다시 알리고, 사라지면 구독을 끝낸다', () => {
    const viewport = stubViewport(390)
    const { result, unmount } = renderHook(() => useTouchLayout())

    viewport.setCoarse(true)
    expect(result.current).toBe(true)
    viewport.resize(1440)
    expect(result.current).toBe(false)

    unmount()
    expect(viewport.listenerCount()).toBe(0)
  })

  it('matchMedia가 없으면 거짓이다', () => {
    expect(renderHook(() => useTouchLayout()).result.current).toBe(false)
  })
})
