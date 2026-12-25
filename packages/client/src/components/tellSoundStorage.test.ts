// 이야기 소리 설정의 저장 테스트(tell-sound 스펙 §3.3).
import { describe, expect, it, vi } from 'vitest'

import { loadTellSound, saveTellSound } from './tellSoundStorage'

const KEY = 'muhan:tellSound:v1'

describe('saveTellSound', () => {
  it.each([
    { on: true, raw: 'on' },
    { on: false, raw: 'off' },
  ])('$on이면 $raw를 쓴다', ({ on, raw }) => {
    const setItem = vi.fn()
    saveTellSound({ setItem }, on)
    expect(setItem.mock.calls).toEqual([[KEY, raw]])
  })

  it('setItem이 던져도 예외가 새지 않는다', () => {
    const setItem = vi.fn(() => {
      throw new Error('QuotaExceededError')
    })
    expect(() => saveTellSound({ setItem }, true)).not.toThrow()
    expect(setItem).toHaveBeenCalledOnce()
  })
})

describe('loadTellSound', () => {
  it.each<{ raw: string | null; on: boolean }>([
    { raw: null, on: false },
    { raw: 'on', on: true },
    { raw: 'off', on: false },
    { raw: '', on: false },
    { raw: 'ON', on: false },
    { raw: 'true', on: false },
  ])('저장된 값이 $raw이면 $on이다', ({ raw, on }) => {
    const getItem = vi.fn(() => raw)
    expect(loadTellSound({ getItem })).toBe(on)
    expect(getItem.mock.calls).toEqual([[KEY]])
  })

  it('getItem이 던지면 끔이다', () => {
    const getItem = vi.fn(() => {
      throw new Error('SecurityError')
    })
    expect(loadTellSound({ getItem })).toBe(false)
    expect(getItem).toHaveBeenCalledOnce()
  })
})
