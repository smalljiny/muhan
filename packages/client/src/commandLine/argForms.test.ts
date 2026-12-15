import { describe, expect, it } from 'vitest'

import { toArgNameForm } from './argForms'

// 인자 하나 → 이름 지목(절단 + 서수 규칙). 컨테이너 지목(interpretItemCommand)·주문 대상(interpretItemUseCommand)이
// 키 이름만 바꿔 공유한다.
describe('toArgNameForm', () => {
  it('서수 1은 생략한다', () => {
    expect(toArgNameForm({ word: '고블린', ordinal: 1 })).toEqual({ target: '고블린' })
  })

  it('범위 안 서수는 싣는다', () => {
    expect(toArgNameForm({ word: '고블린', ordinal: 3 })).toEqual({ target: '고블린', ordinal: 3 })
  })

  it('와이어 상한(32)으로 자른다', () => {
    expect(toArgNameForm({ word: '가'.repeat(40), ordinal: 1 })).toEqual({
      target: '가'.repeat(32),
    })
  })

  it.each([0, -1, 100])('범위 밖 서수 %i는 null이다', (ordinal) => {
    expect(toArgNameForm({ word: '고블린', ordinal })).toBeNull()
  })
})
