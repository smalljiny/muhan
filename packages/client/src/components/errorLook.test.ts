import { errorCodeSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { errorLookOf, type ErrorPlace } from './errorLook'

// 오류의 자리와 모양(quiet-rule-rejections 스펙 §3.1의 표).

const PLACES: readonly ErrorPlace[] = ['entry', 'log', 'map']
const REAL_ERRORS = errorCodeSchema.options.filter((code) => code !== 'rule_rejected')

describe('errorLookOf', () => {
  it('진입하기 전의 거절은 바로 읽히는 안내다', () => {
    expect(errorLookOf('rule_rejected', 'entry')).toEqual({ tone: 'notice', role: 'alert' })
  })

  it('지도 위의 거절은 로그가 읽어 주므로 role이 없는 안내다', () => {
    expect(errorLookOf('rule_rejected', 'map')).toEqual({ tone: 'notice', role: undefined })
  })

  it('로그 위에는 거절을 보이지 않는다', () => {
    expect(errorLookOf('rule_rejected', 'log')).toBeNull()
  })

  it.each(REAL_ERRORS)('%s는 어느 자리에서나 바로 읽히는 오류다', (code) => {
    for (const place of PLACES) {
      expect(errorLookOf(code, place)).toEqual({ tone: 'error', role: 'alert' })
    }
  })
})
