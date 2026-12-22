import { describe, expect, it } from 'vitest'

import { padLegacyStart } from './legacyPad'

// 원본 `%+25s`(command11.c:430) 오른쪽 맞춤. 한글은 EUC-KR 2바이트로 센다(user-finger-lookup 스펙 §3.7).

describe('padLegacyStart', () => {
  it.each([
    ['7바이트 ASCII', 'Unknown', 18],
    ['8바이트 한글', '땅귀신족', 17],
    ['ASCII와 한글 혼합(24바이트)', `${'가'.repeat(11)}ab`, 1],
    ['빈 문자열', '', 25],
  ])('%s는 왼쪽을 공백으로 채운다', (_name, text, spaces) => {
    expect(padLegacyStart(text, 25)).toBe(' '.repeat(spaces) + text)
  })

  it.each([
    ['정확히 25바이트', `${'가'.repeat(12)}a`],
    ['25바이트 초과', '가'.repeat(13)],
  ])('%s면 자르지 않고 그대로 둔다', (_name, text) => {
    expect(padLegacyStart(text, 25)).toBe(text)
  })
})
