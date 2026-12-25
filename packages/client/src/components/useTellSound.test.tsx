// useTellSound — 이야기 소리 설정의 복원·저장과 소리를 푸는 조작(tell-sound 스펙 §3.2·§3.3).
import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubAudioContext, stubBlockedAudio } from '../test/audioContext.testutil'
import { useTellSound } from './useTellSound'

const STORAGE_KEY = 'muhan:tellSound:v1'
const PRESSES = ['pointerdown', 'pointerup', 'click', 'keydown'] as const

/** 호출만 기록하는 저장소. 훅은 마운트 때만 읽으므로 쓴 값을 되돌려주지 않는다. */
function fakeStorage(initial: string | null = null) {
  return {
    getItem: vi.fn((_key: string) => initial),
    setItem: vi.fn((_key: string, _value: string) => {}),
  }
}

const press = (type: string) => document.body.dispatchEvent(new Event(type, { bubbles: true }))
const pressAll = () => PRESSES.forEach(press)

// 전역 셋업의 localStorage.clear()보다 먼저 돌아, 바꿔 둔 localStorage를 되돌린다.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useTellSound — 설정', () => {
  it.each([
    { raw: null, on: false },
    { raw: 'off', on: false },
    { raw: 'huge', on: false },
    { raw: 'on', on: true },
  ])('저장된 값이 $raw이면 $on으로 시작하고 마운트만으로는 저장하지 않는다', ({ raw, on }) => {
    const storage = fakeStorage(raw)
    const { result, rerender } = renderHook(() => useTellSound(storage))
    rerender()

    expect(result.current.on).toBe(on)
    expect(storage.getItem).toHaveBeenCalledTimes(1)
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('켜고 끄면 상태를 바꾸고 저장한다', () => {
    stubAudioContext()
    const storage = fakeStorage()
    const { result } = renderHook(() => useTellSound(storage))

    act(() => result.current.choose(true))
    expect(result.current.on).toBe(true)
    act(() => result.current.choose(false))
    expect(result.current.on).toBe(false)

    expect(storage.setItem.mock.calls).toEqual([
      [STORAGE_KEY, 'on'],
      [STORAGE_KEY, 'off'],
    ])
  })

  it('주입하지 않으면 localStorage에 저장하고 다시 마운트하면 복원한다', () => {
    stubAudioContext()
    const first = renderHook(() => useTellSound())
    act(() => first.result.current.choose(true))
    first.unmount()

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('on')
    expect(renderHook(() => useTellSound()).result.current.on).toBe(true)
  })

  it('저장소가 없거나 던져도 고른 값은 남는다', () => {
    stubAudioContext()
    const denied = () => {
      throw new Error('SecurityError')
    }
    const throwing = renderHook(() => useTellSound({ getItem: denied, setItem: denied }))
    act(() => throwing.result.current.choose(true))
    expect(throwing.result.current.on).toBe(true)

    vi.stubGlobal('localStorage', undefined)
    const missing = renderHook(() => useTellSound())
    expect(missing.result.current.on).toBe(false)
    act(() => missing.result.current.choose(true))
    expect(missing.result.current.on).toBe(true)
  })
})

describe('useTellSound — 소리', () => {
  it('켜는 조작 안에서 바로 한 번 내고, 끌 때는 내지 않는다', () => {
    const contexts = stubAudioContext()
    const { result } = renderHook(() => useTellSound(fakeStorage()))

    act(() => {
      result.current.choose(true)
      // 사람의 조작으로 인정받으려면 핸들러가 끝나기 전이어야 한다.
      expect(contexts[0]?.sounds).toBe(1)
    })
    act(() => result.current.choose(false))
    expect(contexts[0]?.sounds).toBe(1)
  })

  it('StrictMode에서도 한 번 켜면 한 번만 내고 저장하며 컨텍스트는 하나다', () => {
    const contexts = stubAudioContext()
    const storage = fakeStorage()
    const { result } = renderHook(() => useTellSound(storage), { wrapper: StrictMode })

    act(() => result.current.choose(true))
    act(() => result.current.notify())

    expect(contexts).toHaveLength(1)
    expect(contexts[0]?.sounds).toBe(2)
    expect(storage.setItem).toHaveBeenCalledTimes(1)
  })

  it('켠 소리가 풀리기를 기다리는 사이에 끄면 풀린 뒤에도 나지 않는다', async () => {
    const { contexts, release } = stubBlockedAudio()
    const { result } = renderHook(() => useTellSound(fakeStorage()))
    act(() => result.current.choose(true))
    act(() => result.current.choose(false))

    release()
    await act(() => Promise.resolve())
    expect(contexts[0]?.state).toBe('running')
    expect(contexts[0]?.sounds).toBe(0)
  })

  it('꺼져 있으면 알려도 눌러도 AudioContext를 만들지 않는다', () => {
    const contexts = stubAudioContext()
    const { result } = renderHook(() => useTellSound(fakeStorage()))

    act(() => result.current.notify())
    pressAll()

    expect(contexts).toHaveLength(0)
  })

  it('켰다가 끄면 알려도 나지 않는다', () => {
    const contexts = stubAudioContext()
    const { result } = renderHook(() => useTellSound(fakeStorage('on')))
    act(() => result.current.notify())
    expect(contexts[0]?.sounds).toBe(1)

    // 5초 제한이 아니라 꺼져서 나지 않는지 본다.
    const later = performance.now() + 60_000
    vi.spyOn(performance, 'now').mockReturnValue(later)
    act(() => result.current.choose(false))
    act(() => result.current.notify())
    expect(contexts[0]?.sounds).toBe(1)
  })
})

describe('useTellSound — 소리를 푸는 조작', () => {
  it.each(PRESSES)('켜진 채로 연 페이지에서 첫 %s에 resume을 부른다', (type) => {
    const contexts = stubAudioContext({ state: 'suspended' })
    renderHook(() => useTellSound(fakeStorage('on')))
    expect(contexts).toHaveLength(0)

    press(type)
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)
    expect(contexts[0]?.sounds).toBe(0)
  })

  it('안쪽 요소가 전파를 막아도 부른다', () => {
    const contexts = stubAudioContext({ state: 'suspended' })
    renderHook(() => useTellSound(fakeStorage('on')))
    const stop = (event: Event) => event.stopPropagation()
    document.body.addEventListener('keydown', stop)
    press('keydown')
    document.body.removeEventListener('keydown', stop)

    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)
  })

  it('이미 풀렸으면 다시 부르지 않고, 나중에 멈추면 다음 누름에 다시 부른다', () => {
    const contexts = stubAudioContext({ state: 'suspended' })
    renderHook(() => useTellSound(fakeStorage('on')))
    pressAll()
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)

    contexts[0]!.state = 'suspended'
    press('click')
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(2)
    expect(contexts).toHaveLength(1)
  })

  it('끄거나 언마운트하면 더는 부르지 않는다', () => {
    const contexts = stubAudioContext({ state: 'suspended', onResume: () => Promise.resolve() })
    const off = renderHook(() => useTellSound(fakeStorage('on')))
    press('click')
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)
    act(() => off.result.current.choose(false))
    pressAll()
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)

    const gone = renderHook(() => useTellSound(fakeStorage('on')))
    press('click')
    expect(contexts[1]?.resume).toHaveBeenCalledTimes(1)
    gone.unmount()
    pressAll()
    expect(contexts[1]?.resume).toHaveBeenCalledTimes(1)
  })
})
