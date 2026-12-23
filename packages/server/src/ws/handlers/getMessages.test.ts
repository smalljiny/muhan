import { describe, expect, it } from 'vitest'
import { getRejectMessage } from './getMessages.js'

/** 줍기 거부 문구 — 이름이 들어가는 `guarded`만 본다. 나머지 고정 문구는 핸들러 테스트가 단언한다. */
describe('getRejectMessage — 경비 거부', () => {
  it.each([
    ['문지기', '문지기가 당신이 어떤것을 줍는 것을 방해합니다.'],
    ['파수꾼', '파수꾼이 당신이 어떤것을 줍는 것을 방해합니다.'],
  ])('%s의 받침에 맞는 조사를 붙인다', (guardName, expected) => {
    expect(getRejectMessage({ kind: 'guarded', guardName })).toBe(expected)
  })
})
