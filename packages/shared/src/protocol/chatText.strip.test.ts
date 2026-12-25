import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { containsForbiddenChatChars, stripForbiddenChatChars } from '../index.js'

/**
 * 금지 문자와 넘친 결합 문자만 지우는 헬퍼(post-office-mail D7). `normalizeChatText`와 달리 앞뒤 공백과
 * 제어문자 자리를 접지 않으므로 우편 줄의 들여쓰기가 남는다.
 */

describe('stripForbiddenChatChars', () => {
  it.each([
    ['앞뒤 공백 보존', '  들여쓰기  ', '  들여쓰기  '],
    ['벨 제어문자 제거', 'a\u0007b', 'ab'],
    ['탭도 제어문자라 제거', 'a\tb', 'ab'],
    ['폭 0 공백만 있으면 빈 문자열', '\u200B', ''],
    ['양방향 서식 문자 제거', 'a\u202Eb', 'ab'],
    ['ZWJ 보존', '\u200D', '\u200D'],
    ['빈 문자열 그대로', '', ''],
  ])('%s', (_name, input, expected) => {
    expect(stripForbiddenChatChars(input)).toBe(expected)
  })

  it('결과에는 본문 금지 문자가 없다', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (s) => {
        expect(containsForbiddenChatChars(stripForbiddenChatChars(s))).toBe(false)
      }),
    )
  })

  it('두 번 적용해도 같다', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (s) => {
        const once = stripForbiddenChatChars(s)
        expect(stripForbiddenChatChars(once)).toBe(once)
      }),
    )
  })

  it('금지 문자도 이어진 결합 문자 넷도 없는 문자열은 그대로다', () => {
    // 넷째 결합 문자부터는 지운다(chatText.marks.test.ts). 사이에 끼운 보이지 않는 문자는 세지 않고 건너뛴다.
    const fourMarks = /\p{M}(?:\p{Default_Ignorable_Code_Point}*\p{M}){3}/u
    fc.assert(
      fc.property(
        fc
          .string({ unit: 'binary' })
          .filter((s) => !containsForbiddenChatChars(s) && !fourMarks.test(s)),
        (s) => {
          expect(stripForbiddenChatChars(s)).toBe(s)
        },
      ),
    )
  })
})
