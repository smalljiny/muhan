// useTextSize — 글자 크기의 초기 복원·선택·저장과 <html> 속성(web-client-text-size 스펙 §3.1·§3.2).
import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useTextSize } from './useTextSize'

const STORAGE_KEY = 'muhan:textSize:v1'

const attribute = () => document.documentElement.getAttribute('data-text-size')

/** 호출만 기록하는 저장소. 훅은 마운트 때만 읽으므로 쓴 값을 되돌려주지 않는다. */
function fakeStorage(initial: string | null = null) {
  return {
    getItem: vi.fn((_key: string) => initial),
    setItem: vi.fn((_key: string, _value: string) => {}),
  }
}

// 전역 셋업의 localStorage.clear()보다 먼저 돌아, 바꿔 둔 localStorage를 되돌린다.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-text-size')
})

describe('useTextSize — 주입한 저장소', () => {
  it.each(['large', 'larger'])('저장된 %s로 시작해 속성을 달고 한 번만 읽는다', (size) => {
    const storage = fakeStorage(size)
    const { result, rerender } = renderHook(() => useTextSize(storage))
    rerender()

    expect(result.current.size).toBe(size)
    expect(attribute()).toBe(size)
    expect(storage.getItem).toHaveBeenCalledTimes(1)
  })

  it.each([null, 'normal', '{', 'huge'])(
    '저장된 값이 %s이면 보통으로 시작해 속성이 없고 마운트만으로는 저장하지 않는다',
    (raw) => {
      const storage = fakeStorage(raw)
      const { result } = renderHook(() => useTextSize(storage))

      expect(result.current.size).toBe('normal')
      expect(attribute()).toBeNull()
      expect(storage.setItem).not.toHaveBeenCalled()
    },
  )

  it('고르면 속성을 바로 바꾸고 저장하며, 보통을 고르면 속성을 뗀다', () => {
    const storage = fakeStorage()
    const { result } = renderHook(() => useTextSize(storage))

    act(() => result.current.choose('large'))
    expect(attribute()).toBe('large')
    act(() => result.current.choose('larger'))
    expect(attribute()).toBe('larger')
    act(() => result.current.choose('normal'))
    expect(attribute()).toBeNull()

    expect(storage.setItem.mock.calls).toEqual([
      [STORAGE_KEY, 'large'],
      [STORAGE_KEY, 'larger'],
      [STORAGE_KEY, 'normal'],
    ])
  })

  it('StrictMode에서도 한 번 고르면 한 번만 저장하고 속성이 남는다', () => {
    const storage = fakeStorage()
    const { result } = renderHook(() => useTextSize(storage), { wrapper: StrictMode })

    act(() => result.current.choose('large'))

    expect(attribute()).toBe('large')
    expect(storage.setItem).toHaveBeenCalledTimes(1)
  })

  it('getItem과 setItem이 던져도 보통으로 시작하고 고른 값은 남는다', () => {
    const denied = () => {
      throw new Error('SecurityError')
    }
    const storage = { getItem: vi.fn(denied), setItem: vi.fn(denied) }
    const { result, rerender } = renderHook(() => useTextSize(storage))
    expect(result.current.size).toBe('normal')

    act(() => result.current.choose('larger'))
    rerender()

    expect(storage.setItem).toHaveBeenCalledOnce()
    expect(result.current.size).toBe('larger')
    expect(attribute()).toBe('larger')
  })
})

describe('useTextSize — 저장소 미주입', () => {
  it('window.localStorage에 저장하고 다시 마운트하면 복원한다', () => {
    const first = renderHook(() => useTextSize())
    act(() => first.result.current.choose('large'))
    first.unmount()

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('large')
    const second = renderHook(() => useTextSize())
    expect(second.result.current.size).toBe('large')
  })

  it('window.localStorage 접근이 던지면 메모리로만 동작한다', () => {
    const access = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const { result } = renderHook(() => useTextSize())
    expect(access).toHaveBeenCalled()
    expect(result.current.size).toBe('normal')

    act(() => result.current.choose('large'))
    expect(attribute()).toBe('large')
  })

  it('window.localStorage가 undefined이면 메모리로만 동작한다', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(window.localStorage).toBeUndefined()
    const { result } = renderHook(() => useTextSize())
    expect(result.current.size).toBe('normal')

    act(() => result.current.choose('large'))
    expect(attribute()).toBe('large')
  })
})
