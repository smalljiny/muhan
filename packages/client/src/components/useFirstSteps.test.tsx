// useFirstSteps — 안내를 닫은 상태의 복원과 저장(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」).
import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useFirstSteps } from './useFirstSteps'

const STORAGE_KEY = 'muhan:firstSteps:dismissed:v1'

function fakeStorage(initial: string | null = null) {
  return {
    getItem: vi.fn((_key: string) => initial),
    setItem: vi.fn((_key: string, _value: string) => {}),
  }
}

// 전역 셋업의 localStorage.clear()보다 먼저 진짜 저장소로 되돌린다.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useFirstSteps — 주입한 저장소', () => {
  it.each([
    [null, false],
    ['{', false],
    ['true', true],
  ])('저장된 값이 %j이면 dismissed는 %s이고, 한 번만 읽고 쓰지 않는다', (raw, dismissed) => {
    const storage = fakeStorage(raw)
    const { result, rerender } = renderHook(() => useFirstSteps(storage))
    rerender()

    expect(result.current.dismissed).toBe(dismissed)
    expect(storage.getItem).toHaveBeenCalledTimes(1)
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('StrictMode에서도 닫으면 바로 바뀌고 한 번만 저장하며, dismiss의 참조가 같다', () => {
    const storage = fakeStorage()
    const { result } = renderHook(() => useFirstSteps(storage), { wrapper: StrictMode })
    const { dismiss } = result.current
    expect(storage.setItem).not.toHaveBeenCalled()

    act(() => dismiss())

    expect(result.current.dismissed).toBe(true)
    expect(result.current.dismiss).toBe(dismiss)
    expect(storage.setItem.mock.calls).toEqual([[STORAGE_KEY, 'true']])
  })

  it('읽기와 쓰기가 던져도 닫을 수 있다', () => {
    const denied = () => {
      throw new DOMException('denied', 'SecurityError')
    }
    const { result } = renderHook(() => useFirstSteps({ getItem: denied, setItem: denied }))
    expect(result.current.dismissed).toBe(false)

    act(() => result.current.dismiss())

    expect(result.current.dismissed).toBe(true)
  })
})

describe('useFirstSteps — 저장소 미주입', () => {
  it('localStorage에 저장하고 다시 마운트하면 닫힌 채 시작한다', () => {
    const first = renderHook(() => useFirstSteps())
    act(() => first.result.current.dismiss())
    first.unmount()

    expect(localStorage.getItem(STORAGE_KEY)).toBe('true')
    expect(renderHook(() => useFirstSteps()).result.current.dismissed).toBe(true)
  })

  it.each([
    [
      '접근이 던지면',
      () => {
        vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
          throw new DOMException('denied', 'SecurityError')
        })
      },
    ],
    ['없으면', () => vi.stubGlobal('localStorage', undefined)],
  ])('localStorage %s 메모리로만 동작한다', (_name, breakStorage) => {
    breakStorage()
    const { result } = renderHook(() => useFirstSteps())
    expect(result.current.dismissed).toBe(false)

    act(() => result.current.dismiss())

    expect(result.current.dismissed).toBe(true)
  })
})
