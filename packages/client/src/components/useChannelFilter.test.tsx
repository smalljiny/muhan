// useChannelFilter — 끈 채널 상태의 초기 복원·토글·저장(chat-channel-stream-filter 스펙 §3.4·§3.9).
import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadHiddenChannels, saveHiddenChannels } from './channelFilterStorage'
import { useChannelFilter } from './useChannelFilter'

// 구현은 그대로 두고 호출만 기록한다. 저장 함수가 오류를 삼켜 화면만으로는 불렸는지 알 수 없다.
vi.mock('./channelFilterStorage', { spy: true })

const STORAGE_KEY = 'muhan:eventLog:hiddenChannels:v1'

function stored(...hidden: string[]): string {
  return JSON.stringify({ hidden })
}

/** 호출만 기록하는 저장소. 훅은 마운트 때만 읽으므로 쓴 값을 되돌려주지 않는다. */
function fakeStorage(initial: string | null = null) {
  return {
    getItem: vi.fn((_key: string) => initial),
    setItem: vi.fn((_key: string, _value: string) => {}),
  }
}

// 이 파일의 afterEach는 전역 셋업의 afterEach보다 먼저 돈다. 던지거나 undefined인 localStorage를 여기서
// 되돌려야 전역 localStorage.clear()가 진짜 저장소를 비운다.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useChannelFilter — 주입한 저장소', () => {
  it('저장된 값으로 시작하고 다시 렌더해도 한 번만 읽는다', () => {
    const storage = fakeStorage(stored('broadcast', 'cheer'))
    const { result, rerender } = renderHook(() => useChannelFilter(storage))
    rerender()

    expect(result.current.hidden).toEqual(new Set(['broadcast', 'cheer']))
    expect(storage.getItem).toHaveBeenCalledTimes(1)
  })

  it('저장된 값이 없으면 모두 켠 상태로 시작하고 마운트만으로는 저장하지 않는다', () => {
    const storage = fakeStorage()
    const { result, rerender } = renderHook(() => useChannelFilter(storage))
    rerender()

    expect(result.current.hidden).toEqual(new Set())
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('토글하면 이전 Set은 그대로 두고 새 Set을 만들어 저장한다', () => {
    const storage = fakeStorage(stored('say'))
    const { result } = renderHook(() => useChannelFilter(storage))
    const before = result.current.hidden

    act(() => result.current.toggle('broadcast'))

    expect(result.current.hidden).not.toBe(before)
    expect(before).toEqual(new Set(['say']))
    expect(result.current.hidden).toEqual(new Set(['say', 'broadcast']))
    expect(storage.setItem.mock.calls).toEqual([[STORAGE_KEY, stored('say', 'broadcast')]])
  })

  it('같은 채널을 두 번 토글하면 원래 구성으로 돌아온다', () => {
    const storage = fakeStorage(stored('say'))
    const { result } = renderHook(() => useChannelFilter(storage))

    act(() => result.current.toggle('tell'))
    act(() => result.current.toggle('tell'))

    expect(result.current.hidden).toEqual(new Set(['say']))
    expect(storage.setItem).toHaveBeenLastCalledWith(STORAGE_KEY, stored('say'))
  })

  it('한 이벤트 안에서 연속으로 토글해도 앞선 토글을 잃지 않는다', () => {
    const storage = fakeStorage()
    const { result } = renderHook(() => useChannelFilter(storage))

    act(() => {
      result.current.toggle('say')
      result.current.toggle('yell')
    })

    expect(result.current.hidden).toEqual(new Set(['say', 'yell']))
    expect(storage.setItem).toHaveBeenLastCalledWith(STORAGE_KEY, stored('say', 'yell'))
  })

  it('toggle 참조는 토글과 재렌더 뒤에도 같다', () => {
    const storage = fakeStorage()
    const { result, rerender } = renderHook(() => useChannelFilter(storage))
    const { toggle } = result.current

    act(() => toggle('say'))
    rerender()

    expect(result.current.toggle).toBe(toggle)
  })

  it('StrictMode에서도 토글 한 번에 한 번만 저장한다', () => {
    const storage = fakeStorage()
    const { result } = renderHook(() => useChannelFilter(storage), { wrapper: StrictMode })
    expect(storage.setItem).not.toHaveBeenCalled()

    act(() => result.current.toggle('say'))

    expect(result.current.hidden).toEqual(new Set(['say']))
    expect(storage.setItem).toHaveBeenCalledTimes(1)
  })

  it('setItem이 던져도 메모리 상태는 바뀐다', () => {
    const storage = fakeStorage()
    storage.setItem.mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    const { result } = renderHook(() => useChannelFilter(storage))

    act(() => result.current.toggle('notice'))

    expect(result.current.hidden).toEqual(new Set(['notice']))
  })
})

describe('useChannelFilter — 저장소 미주입', () => {
  it('window.localStorage에 저장하고 다시 마운트하면 복원한다', () => {
    const first = renderHook(() => useChannelFilter())
    expect(first.result.current.hidden).toEqual(new Set())

    act(() => first.result.current.toggle('cheer'))
    first.unmount()

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(stored('cheer'))
    const second = renderHook(() => useChannelFilter())
    expect(second.result.current.hidden).toEqual(new Set(['cheer']))
  })

  it('window.localStorage 접근이 던지면 메모리로만 동작한다', () => {
    const access = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const { result } = renderHook(() => useChannelFilter())
    expect(access).toHaveBeenCalled()
    expect(result.current.hidden).toEqual(new Set())

    act(() => result.current.toggle('pose'))
    expect(result.current.hidden).toEqual(new Set(['pose']))

    act(() => result.current.toggle('pose'))
    expect(result.current.hidden).toEqual(new Set())
  })

  it('window.localStorage가 undefined이면 읽기와 쓰기 없이 메모리로만 동작한다', () => {
    vi.mocked(loadHiddenChannels).mockClear()
    vi.mocked(saveHiddenChannels).mockClear()
    vi.stubGlobal('localStorage', undefined)
    expect(window.localStorage).toBeUndefined()
    const { result } = renderHook(() => useChannelFilter())
    expect(result.current.hidden).toEqual(new Set())

    act(() => result.current.toggle('pose'))
    expect(result.current.hidden).toEqual(new Set(['pose']))
    act(() => result.current.toggle('pose'))
    expect(result.current.hidden).toEqual(new Set())

    expect(loadHiddenChannels).not.toHaveBeenCalled()
    expect(saveHiddenChannels).not.toHaveBeenCalled()
  })
})
