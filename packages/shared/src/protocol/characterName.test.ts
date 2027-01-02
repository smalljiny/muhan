import { describe, expect, it } from 'vitest'
import { checkCharacterName } from './characterName.js'
import { CHARACTER_NAME_MAX } from './payloads.js'

const STACKED = `가${'\u0301'.repeat(4)}`

describe('checkCharacterName', () => {
  it.each([
    ['forbidden_char', '홍\u200B길동'],
    ['stacked_marks', STACKED],
    ['space', '홍 길동'],
    ['empty', ''],
    ['too_long', '가'.repeat(CHARACTER_NAME_MAX + 1)],
  ])('까닭 %s를 돌려준다', (reason, raw) => {
    expect(checkCharacterName(raw)).toEqual({ ok: false, reason })
  })

  it.each([
    ['forbidden_char', '결합 문자', `\u200B${STACKED}`],
    ['forbidden_char', '안쪽 공백', '홍 길\u200B동'],
    ['forbidden_char', '빈 이름(trim이 지우는 금지 문자)', '\n'],
    ['forbidden_char', '길이', `${'가'.repeat(CHARACTER_NAME_MAX + 1)}\u200B`],
    ['stacked_marks', '안쪽 공백', `${STACKED} 나`],
    ['stacked_marks', '길이', `${STACKED}${'가'.repeat(CHARACTER_NAME_MAX)}`],
    ['space', '길이', `가 ${'가'.repeat(CHARACTER_NAME_MAX)}`],
  ])('두 까닭에 함께 걸리면 앞선 %s를 준다 (뒤의 까닭: %s)', (reason, _later, raw) => {
    expect(checkCharacterName(raw)).toEqual({ ok: false, reason })
  })

  it('앞뒤 공백을 지운 이름을 돌려준다', () => {
    expect(checkCharacterName('  홍길동  ')).toEqual({ ok: true, name: '홍길동' })
  })

  it('띄어쓰기뿐이면 empty다', () => {
    expect(checkCharacterName('   ')).toEqual({ ok: false, reason: 'empty' })
  })

  it('결합 문자 셋은 받는다', () => {
    const name = `가${'\u0301'.repeat(3)}`
    expect(checkCharacterName(name)).toEqual({ ok: true, name })
  })

  it('40자는 받고 41자는 too_long이다', () => {
    const name = '가'.repeat(40)
    expect(checkCharacterName(` ${name} `)).toEqual({ ok: true, name })
    expect(checkCharacterName(`${name}가`)).toEqual({ ok: false, reason: 'too_long' })
  })

  it('길이는 코드 포인트로 센다', () => {
    const name = '😀'.repeat(40)
    expect(checkCharacterName(name)).toEqual({ ok: true, name })
    expect(checkCharacterName(`${name}😀`)).toEqual({ ok: false, reason: 'too_long' })
  })
})
