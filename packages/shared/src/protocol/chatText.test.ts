import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { normalizeChatText, containsForbiddenChatChars } from './chatText.js'

describe('normalizeChatText', () => {
  it.each([
    [
      '줄바꿈 뒤 화자 흉내는 한 줄로 접힌다',
      '안녕\n[말] 나래: 돈 좀 줘',
      '안녕 [말] 나래: 돈 좀 줘',
    ],
    ['\\r\\n은 공백 하나가 된다', 'a\r\nb', 'a b'],
    ['탭·줄바꿈 연속 구간은 공백 하나가 된다', 'a\t\t\nb', 'a b'],
    ['C1 제어문자(U+0085)는 공백이 된다', 'a\u0085b', 'a b'],
    ['DEL(U+007F)은 공백이 된다', 'a\u007Fb', 'a b'],
    ['양방향 서식 문자는 지운다', '\u202Ea\u2066b\u2069', 'ab'],
    ['줄 구분자(U+2028)는 지운다', 'a\u2028b', 'ab'],
    ['문단 구분자(U+2029)는 지운다', 'a\u2029b', 'ab'],
    ['서식 문자를 먼저 지워 양쪽 제어문자가 공백 하나로 접힌다', 'a\n\u200E\nb', 'a b'],
    ['공백·제어문자만 있으면 빈 문자열이 된다', '  \n\t ', ''],
    ['앞뒤 공백을 지운다', '  안녕  ', '안녕'],
    ['앞뒤 제어문자도 지운다', '\n안녕\t', '안녕'],
    ['일반 한글·공백·이모지는 보존한다', '안녕 하세요 😀 반가워', '안녕 하세요 😀 반가워'],
    ['본문 가운데 연속 공백은 보존한다', 'a  b', 'a  b'],
    ['빈 문자열은 빈 문자열이다', '', ''],
  ])('%s', (_name, input, expected) => {
    expect(normalizeChatText(input)).toBe(expected)
  })
})

describe('containsForbiddenChatChars', () => {
  it.each([
    ['\\n', 'a\nb'],
    ['\\r', 'a\rb'],
    ['\\t', 'a\tb'],
    ['U+0000', 'a\u0000b'],
    ['U+007F', 'a\u007Fb'],
    ['U+0085', 'a\u0085b'],
    ['U+200E', 'a\u200Eb'],
    ['U+200F', 'a\u200Fb'],
    ['U+202A', 'a\u202Ab'],
    ['U+202E', 'a\u202Eb'],
    ['U+2066', 'a\u2066b'],
    ['U+2069', 'a\u2069b'],
    ['U+2028', 'a\u2028b'],
    ['U+2029', 'a\u2029b'],
  ])('%s를 담으면 true', (_name, input) => {
    expect(containsForbiddenChatChars(input)).toBe(true)
  })

  it.each([
    ['일반 한글', '안녕 [말] 나래: 돈 좀 줘'],
    ['이모지', '😀'],
    ['빈 문자열', ''],
    ['범위 밖 서식 문자(U+200D ZWJ)', 'a\u200Db'],
  ])('%s는 false', (_name, input) => {
    expect(containsForbiddenChatChars(input)).toBe(false)
  })

  it('정규화 결과는 금지 문자를 담지 않는다', () => {
    const raw = '안녕\n\u202E[말] 나래:\u2028 돈 좀 줘\u0085'
    expect(containsForbiddenChatChars(raw)).toBe(true)
    expect(containsForbiddenChatChars(normalizeChatText(raw))).toBe(false)
  })
})

// 제어·서식·구분자 문자가 실제로 자주 섞이도록 조각을 섞어 만든 임의 문자열.
const forbiddenChar = fc.constantFrom(
  '\n',
  '\r',
  '\t',
  '\u0000',
  '\u001F',
  '\u007F',
  '\u0080',
  '\u0085',
  '\u009F',
  '\u200E',
  '\u200F',
  '\u202A',
  '\u202E',
  '\u2066',
  '\u2069',
  '\u2028',
  '\u2029',
)
const chatPiece = fc.oneof(
  forbiddenChar,
  fc.constantFrom(' ', '  ', '가', 'a', '😀', '[말] 나래: '),
  fc.string({ unit: 'binary', maxLength: 4 }),
  fc.string({ unit: 'grapheme-ascii', maxLength: 4 }),
)
const chatString = fc.array(chatPiece, { maxLength: 12 }).map((parts) => parts.join(''))

describe('normalizeChatText property', () => {
  it('정규화 결과는 금지 문자를 담지 않는다', () => {
    fc.assert(fc.property(chatString, (s) => !containsForbiddenChatChars(normalizeChatText(s))))
  })

  it('정규화 결과 길이는 입력 길이 이하다', () => {
    fc.assert(fc.property(chatString, (s) => normalizeChatText(s).length <= s.length))
  })

  it('정규화는 멱등이다', () => {
    fc.assert(
      fc.property(chatString, (s) => {
        const once = normalizeChatText(s)
        return normalizeChatText(once) === once
      }),
    )
  })
})
