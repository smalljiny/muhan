import { describe, it, expect } from 'vitest'
import { resolveVerb } from './resolveVerb.js'

describe('resolveVerb', () => {
  it.each(['주워', '주', '가져', '꺼내', '꺼'])('%s → get', (verb) => {
    expect(resolveVerb(verb)).toBe('get')
  })

  it.each(['버려', '버', '넣어', '넣'])('%s → drop', (verb) => {
    expect(resolveVerb(verb)).toBe('drop')
  })

  it('가는 go의 정확 일치라 앞선 가져(get) 접두 일치보다 이긴다', () => {
    expect(resolveVerb('가')).toBe('go')
  })

  it('주문 → cast', () => {
    expect(resolveVerb('주문')).toBe('cast')
  })

  it('정확 일치가 표에서 앞선 접두 일치보다 이긴다', () => {
    // 감은 감정(info_obj)이 앞서 접두로 걸리지만 뒤의 감(action) 정확 일치가 이긴다.
    expect(resolveVerb('감')).toBe('action')
  })

  it('정확 일치가 없으면 표 순서상 첫 접두 일치를 고른다', () => {
    // 보는 보다(look)가 보아(action)보다 표에서 앞선다.
    expect(resolveVerb('보')).toBe('look')
  })

  it('표에 없는 동사는 null', () => {
    expect(resolveVerb('없는동사')).toBeNull()
  })

  it('빈 문자열은 null', () => {
    expect(resolveVerb('')).toBeNull()
  })
})
