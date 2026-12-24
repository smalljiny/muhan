// 안내를 닫았는지의 저장 테스트(docs/specs/transport-shell.md 「처음 들어온 사람의 안내」).
import { describe, expect, it, vi } from 'vitest'

import { loadFirstStepsDismissed, saveFirstStepsDismissed } from './firstStepsStorage'

const KEY = 'muhan:firstSteps:dismissed:v1'

/** 저장 키에만 raw가 들어 있는 저장소. */
const storageWith = (raw: string | null) => ({
  getItem: (key: string) => (key === KEY ? raw : null),
})

describe('saveFirstStepsDismissed', () => {
  it('닫았다고 쓴다', () => {
    const setItem = vi.fn()
    saveFirstStepsDismissed({ setItem })
    expect(setItem.mock.calls).toEqual([[KEY, 'true']])
  })

  it('setItem이 던져도 예외가 새지 않는다', () => {
    const setItem = vi.fn(() => {
      throw new Error('QuotaExceededError')
    })
    expect(() => saveFirstStepsDismissed({ setItem })).not.toThrow()
    expect(setItem).toHaveBeenCalledOnce()
  })
})

describe('loadFirstStepsDismissed', () => {
  it('쓴 값을 읽으면 닫은 것이다', () => {
    expect(loadFirstStepsDismissed(storageWith('true'))).toBe(true)
  })

  it.each([null, '', 'false', '1', 'TRUE', ' true', '"true"', '{', 'null'])(
    '없거나 깨진 값(%j)은 닫지 않은 것이다',
    (raw) => {
      expect(loadFirstStepsDismissed(storageWith(raw))).toBe(false)
    },
  )

  it('getItem이 던지면 닫지 않은 것이다', () => {
    const getItem = () => {
      throw new Error('SecurityError')
    }
    expect(loadFirstStepsDismissed({ getItem })).toBe(false)
  })
})
