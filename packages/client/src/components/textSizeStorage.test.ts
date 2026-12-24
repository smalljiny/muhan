// 글자 크기 저장 테스트(web-client-text-size 스펙 §3.2).
import { describe, expect, it, vi } from 'vitest'

import { loadTextSize, saveTextSize, TEXT_SIZES } from './textSizeStorage'

const KEY = 'muhan:textSize:v1'

/** Map으로 흉내 낸 저장소. initial을 주면 저장 키에 그 문자열이 들어 있다. */
function fakeStorage(initial?: string) {
  const values = new Map<string, string>(initial === undefined ? [] : [[KEY, initial]])
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value)
    }),
  }
}

describe('saveTextSize', () => {
  it('고른 크기의 이름을 그대로 쓴다', () => {
    const storage = fakeStorage()
    saveTextSize(storage, 'larger')
    expect(storage.setItem.mock.calls).toEqual([[KEY, 'larger']])
  })

  it('setItem이 던져도 예외가 새지 않는다', () => {
    const setItem = vi.fn(() => {
      throw new Error('QuotaExceededError')
    })
    expect(() => saveTextSize({ setItem }, 'large')).not.toThrow()
    expect(setItem).toHaveBeenCalledOnce()
  })
})

describe('loadTextSize', () => {
  it.each(TEXT_SIZES)('저장한 $id를 그대로 읽는다', ({ id }) => {
    const storage = fakeStorage()
    saveTextSize(storage, id)
    expect(loadTextSize(storage)).toBe(id)
  })

  it.each<{ name: string; raw: string | undefined }>([
    { name: '키 없음', raw: undefined },
    { name: '빈 문자열', raw: '' },
    { name: '깨진 값', raw: '{"size":' },
    { name: '모르는 이름', raw: 'huge' },
    { name: '대소문자가 다른 이름', raw: 'LARGE' },
    { name: '객체에 원래 있는 이름', raw: 'constructor' },
  ])('정의에 맞지 않는 값은 보통이다 — $name', ({ raw }) => {
    expect(loadTextSize(fakeStorage(raw))).toBe('normal')
  })

  it('getItem이 던지면 보통이다', () => {
    const getItem = () => {
      throw new Error('SecurityError')
    }
    expect(loadTextSize({ getItem })).toBe('normal')
  })
})
