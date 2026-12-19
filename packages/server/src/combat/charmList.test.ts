import { describe, expect, it } from 'vitest'
import { addCharm, isCharmed, removeCharm } from './charmList.js'

describe('addCharm', () => {
  it('없는 이름을 끝에 추가한 새 배열을 반환한다', () => {
    expect(addCharm(['고블린'], '오크')).toEqual(['고블린', '오크'])
  })

  it('빈 목록에 추가한다', () => {
    expect(addCharm([], '오크')).toEqual(['오크'])
  })

  it('이미 있는 이름은 무시한다(내용 동일)', () => {
    expect(addCharm(['고블린', '오크'], '오크')).toEqual(['고블린', '오크'])
  })

  it('입력 배열을 변형하지 않고 항상 새 배열을 반환한다', () => {
    const input = Object.freeze(['고블린'])
    const added = addCharm(input, '오크')
    const dup = addCharm(input, '고블린')
    expect(input).toEqual(['고블린'])
    expect(added).not.toBe(input)
    expect(dup).not.toBe(input)
  })
})

describe('isCharmed', () => {
  it('이름이 있으면 true, 없으면 false', () => {
    expect(isCharmed(['고블린'], '고블린')).toBe(true)
    expect(isCharmed(['고블린'], '오크')).toBe(false)
    expect(isCharmed([], '오크')).toBe(false)
  })
})

describe('removeCharm', () => {
  it('첫 일치 하나만 제거한다', () => {
    expect(removeCharm(['오크', '고블린', '오크'], '오크')).toEqual(['고블린', '오크'])
  })

  it('없는 이름을 제거하면 내용이 같은 새 배열을 반환한다', () => {
    const input = Object.freeze(['고블린'])
    const out = removeCharm(input, '오크')
    expect(out).toEqual(['고블린'])
    expect(out).not.toBe(input)
  })

  it('입력 배열을 변형하지 않는다', () => {
    const input = Object.freeze(['고블린', '오크'])
    removeCharm(input, '고블린')
    expect(input).toEqual(['고블린', '오크'])
  })
})
