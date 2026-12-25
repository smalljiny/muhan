import { describe, expect, it } from 'vitest'
import { isIgnored, toggleIgnored } from './ignoreList.js'

/**
 * 듣기거부 목록 순수 함수(command9.c:597-634, 스펙 §3.5) — 추가는 앞에 붙고, 포함 검사·삭제는 ASCII 대소문자를
 * 무시한다. 목록 문자열(`듣기 거부된 사용자: …`)은 클라이언트가 만든다(이벤트는 names만 싣는다).
 */

describe('toggleIgnored', () => {
  it('목록에 없는 이름은 앞에 붙인다', () => {
    expect(toggleIgnored(['영희'], '철수')).toEqual({
      list: ['철수', '영희'],
      name: '철수',
      change: 'added',
    })
  })

  it('목록에 있는 이름은 대소문자를 무시하고 뺀다 — name은 목록에 있던 표기다', () => {
    expect(toggleIgnored(['Kim', 'Lee'], 'kim')).toEqual({
      list: ['Lee'],
      name: 'Kim',
      change: 'removed',
    })
  })

  it('입력 배열은 불변이다', () => {
    const list = Object.freeze(['Kim'])
    toggleIgnored(list, 'Lee')
    toggleIgnored(list, 'KIM')
    expect(list).toEqual(['Kim'])
  })
})

describe('isIgnored', () => {
  it('대소문자를 무시하고 포함을 검사한다', () => {
    expect(isIgnored(['Kim'], 'KIM')).toBe(true)
    expect(isIgnored(['Kim'], 'Ki')).toBe(false)
    expect(isIgnored([], 'Kim')).toBe(false)
  })
})
