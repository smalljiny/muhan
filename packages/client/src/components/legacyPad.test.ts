import { describe, expect, it } from 'vitest'

import { padLegacy, truncLegacy } from './legacyPad'

// 원본 `%-N.Ns`의 바이트 폭 자르기(info-who-list 스펙 §3.4, 계획 P6). 한글은 EUC-KR 2바이트로 센다.

describe('truncLegacy', () => {
  it('3글자 직업 "권법가"를 4바이트 "권법"으로 자른다', () => {
    expect(truncLegacy('권법가', 4)).toBe('권법')
  })

  it('3글자 직업 "운영자"를 4바이트 "운영"으로 자른다', () => {
    expect(truncLegacy('운영자', 4)).toBe('운영')
  })

  it('폭 안의 ASCII는 그대로 둔다', () => {
    expect(truncLegacy('abc', 4)).toBe('abc')
  })

  it('폭을 넘기는 한글은 반쪽으로 자르지 않고 통째로 버린다(P6)', () => {
    expect(truncLegacy('a권법', 4)).toBe('a권')
  })

  it('버려진 반쪽 폭은 뒤이은 padLegacy가 공백으로 채운다', () => {
    expect(padLegacy(truncLegacy('a권법', 4), 4)).toBe('a권 ')
  })

  it('빈 문자열은 빈 문자열이다', () => {
    expect(truncLegacy('', 4)).toBe('')
  })
})
