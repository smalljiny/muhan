import { truncateLegacyBytes } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { padLegacy } from './legacyPad'

// 원본 `%-N.Ns`(info-who-list 스펙 §3.4, 계획 P6): 바이트 폭으로 자른 뒤 모자란 칸을 채운다.

describe('padLegacy', () => {
  it('버려진 반쪽 폭은 뒤이은 padLegacy가 공백으로 채운다', () => {
    expect(padLegacy(truncateLegacyBytes('a권법', 4), 4)).toBe('a권 ')
  })
})
