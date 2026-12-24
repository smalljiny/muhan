// 보인 안내의 저장 테스트(web-client-first-time-tips 스펙 §3.3).
import { describe, expect, it, vi } from 'vitest'

import { TIPS } from './firstTimeTips'
import { FIRST_TIME_TIPS_SEEN, loadSeenTips, saveSeenTips } from './firstTimeTipsStorage'

const KEY = 'muhan:firstTimeTips:seen:v1'
const denied = () => {
  throw new DOMException('denied', 'SecurityError')
}

/** 저장 키에만 raw가 들어 있는 저장소. */
const storageWith = (raw: string | null) => ({
  getItem: (key: string) => (key === KEY ? raw : null),
  setItem: vi.fn((_key: string, _value: string) => {}),
})

describe('loadSeenTips', () => {
  it('저장한 종류를 읽는다', () => {
    expect(loadSeenTips(storageWith('["fight","mail"]'))).toEqual(['fight', 'mail'])
  })

  it('모르는 종류와 문자열이 아닌 것은 버린다', () => {
    const raw = '["fight","toString","__proto__","",1,null,["mail"],{"a":1},"train"]'
    expect(loadSeenTips(storageWith(raw))).toEqual(['fight', 'train'])
  })

  it.each([null, '', '{', 'null', 'true', '1', '"fight"', '{"fight":true}', '[]'])(
    '없거나 깨졌거나 배열이 아닌 값(%j)은 빈 것이다',
    (raw) => {
      expect(loadSeenTips(storageWith(raw))).toEqual([])
    },
  )

  it('getItem이 던지면 빈 것이다', () => {
    expect(loadSeenTips({ getItem: denied })).toEqual([])
  })
})

describe('saveSeenTips', () => {
  it('저장소의 지금 값과 합쳐 쓰고 겹치는 것은 하나만 둔다', () => {
    const storage = storageWith('["mail","fight","옛것"]')
    saveSeenTips(storage, ['fight', 'item'])
    expect(storage.setItem.mock.calls).toEqual([[KEY, '["mail","fight","item"]']])
  })

  it('깨진 값은 덮어쓴다', () => {
    const storage = storageWith('{')
    saveSeenTips(storage, ['tell'])
    expect(storage.setItem.mock.calls).toEqual([[KEY, '["tell"]']])
  })

  it('getItem이 던져도 쓰고, setItem이 던져도 예외가 새지 않는다', () => {
    const setItem = vi.fn()
    saveSeenTips({ getItem: denied, setItem }, ['tell'])
    expect(setItem.mock.calls).toEqual([[KEY, '["tell"]']])

    expect(() => saveSeenTips({ getItem: () => null, setItem: denied }, ['tell'])).not.toThrow()
  })
})

describe('FIRST_TIME_TIPS_SEEN', () => {
  it('모든 안내를 이미 본 상태의 항목이다', () => {
    expect(FIRST_TIME_TIPS_SEEN.name).toBe(KEY)
    expect(loadSeenTips(storageWith(FIRST_TIME_TIPS_SEEN.value))).toEqual(Object.keys(TIPS))
  })
})
