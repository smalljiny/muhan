import { describe, expect, it } from 'vitest'
import { toSenderName } from './senderName.js'

/**
 * 보낸이 이름은 답장할 사람을 가리킨다. 결합 문자를 줄이면 앞 셋이 같은 다른 사람의 이름이 되어 답장이 그
 * 사람에게 간다(stacked-marks-limit). 결합 문자는 이스케이프로 적는다.
 */
describe('toSenderName — 이어진 결합 문자', () => {
  const named = (marks: number) => `가${'\u0301'.repeat(marks)}람`

  it('다섯이 이어진 이름도 그대로다', () => {
    expect(toSenderName(named(5))).toBe(named(5))
  })

  it('앞 셋만 같은 다른 이름과 같아지지 않는다', () => {
    expect(toSenderName(named(5))).not.toBe(toSenderName(named(3)))
  })
})
