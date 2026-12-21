import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  normalizeChatText,
  containsForbiddenChatChars,
  containsForbiddenNameChars,
} from './chatText.js'

// 보이지 않는 문자(폭 0 서식 문자·한글 채움 문자)와 ALM — 스펙 목표 1에서 새로 막는 문자.
const NEW_INVISIBLE_CHARS: readonly (readonly [string, string])[] = [
  ['U+061C', '\u061C'],
  ['U+00AD', '\u00AD'],
  ['U+180E', '\u180E'],
  ['U+200B', '\u200B'],
  ['U+2060', '\u2060'],
  ['U+2061', '\u2061'],
  ['U+2062', '\u2062'],
  ['U+2063', '\u2063'],
  ['U+2064', '\u2064'],
  ['U+FEFF', '\uFEFF'],
  ['U+115F', '\u115F'],
  ['U+1160', '\u1160'],
  ['U+3164', '\u3164'],
  ['U+FFA0', '\uFFA0'],
]

// 기존 본문 금지 문자(제어문자·양방향 서식 문자·줄·문단 구분자) 대표.
const LEGACY_FORBIDDEN_CHARS: readonly (readonly [string, string])[] = [
  ['\\n', '\n'],
  ['\\r', '\r'],
  ['\\t', '\t'],
  ['U+0000', '\u0000'],
  ['U+007F', '\u007F'],
  ['U+0085', '\u0085'],
  ['U+200E', '\u200E'],
  ['U+200F', '\u200F'],
  ['U+202A', '\u202A'],
  ['U+202B', '\u202B'],
  ['U+202C', '\u202C'],
  ['U+202D', '\u202D'],
  ['U+202E', '\u202E'],
  ['U+2066', '\u2066'],
  ['U+2067', '\u2067'],
  ['U+2068', '\u2068'],
  ['U+2069', '\u2069'],
  ['U+2028', '\u2028'],
  ['U+2029', '\u2029'],
]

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

describe('normalizeChatText 보이지 않는 문자', () => {
  it.each(NEW_INVISIBLE_CHARS)('%s는 지운다', (_name, ch) => {
    expect(normalizeChatText(`a${ch}b`)).toBe('ab')
  })

  it.each([
    ['한글 채움 문자만', '\u3164'],
    ['ZWSP·BOM만', '\u200B\uFEFF'],
    ['채움 문자와 공백만', '\uFFA0 \u3164'],
    ['ZWJ 하나', '\u200D'],
    ['ZWNJ 하나', '\u200C'],
    ['ZWJ와 공백', '\u200D \u200D'],
    ['ZWNJ·ZWJ와 공백·탭', ' \u200C\t\u200D '],
  ])('%s 남은 본문은 빈 문자열이 된다', (_name, input) => {
    expect(normalizeChatText(input)).toBe('')
  })

  it.each([
    ['ZWJ 결합 이모지', '👨\u200D👩'],
    ['글자 사이 ZWNJ', 'a\u200Cb'],
    ['한글 음절', '가람'],
    ['안쪽 일반 공백', '가 람'],
    ['이모지 단독', '😀'],
  ])('%s는 보존한다', (_name, input) => {
    expect(normalizeChatText(input)).toBe(input)
  })
})

describe('containsForbiddenChatChars', () => {
  it.each([...LEGACY_FORBIDDEN_CHARS, ...NEW_INVISIBLE_CHARS])('%s를 담으면 true', (_name, ch) => {
    expect(containsForbiddenChatChars(`a${ch}b`)).toBe(true)
  })

  it.each([
    ['일반 한글', '안녕 [말] 나래: 돈 좀 줘'],
    ['이모지', '😀'],
    ['빈 문자열', ''],
    ['범위 밖 서식 문자(U+200D ZWJ)', 'a\u200Db'],
    ['범위 밖 서식 문자(U+200C ZWNJ)', 'a\u200Cb'],
    ['\\p{Cf} 전체를 막지 않음(U+0600)', 'a\u0600b'],
  ])('%s는 false', (_name, input) => {
    expect(containsForbiddenChatChars(input)).toBe(false)
  })

  it('정규화 결과는 금지 문자를 담지 않는다', () => {
    const raw = '안녕\n\u202E[말] 나래:\u2028 돈 좀 줘\u0085'
    expect(containsForbiddenChatChars(raw)).toBe(true)
    expect(containsForbiddenChatChars(normalizeChatText(raw))).toBe(false)
  })
})

describe('containsForbiddenNameChars', () => {
  const NAME_FORBIDDEN_CHARS: readonly (readonly [string, string])[] = [
    ...LEGACY_FORBIDDEN_CHARS,
    ...NEW_INVISIBLE_CHARS,
    ['U+200C', '\u200C'],
    ['U+200D', '\u200D'],
  ]

  it.each(NAME_FORBIDDEN_CHARS)('%s가 앞·가운데·뒤 어디에 있어도 true', (_name, ch) => {
    expect(containsForbiddenNameChars(`${ch}가람`)).toBe(true)
    expect(containsForbiddenNameChars(`가${ch}람`)).toBe(true)
    expect(containsForbiddenNameChars(`가람${ch}`)).toBe(true)
  })

  it.each([
    ['한글 이름', '가람'],
    ['긴 한글 이름', '무한전사'],
    ['안쪽 일반 공백', '가 람'],
    ['빈 문자열', ''],
  ])('%s는 false', (_name, input) => {
    expect(containsForbiddenNameChars(input)).toBe(false)
  })
})

// 제어·서식·구분자 문자가 실제로 자주 섞이도록 조각을 섞어 만든 임의 문자열.
const forbiddenChar = fc.constantFrom(
  ...[...LEGACY_FORBIDDEN_CHARS, ...NEW_INVISIBLE_CHARS].map(([, ch]) => ch),
  // 표 밖의 C0·C1 경계 제어문자.
  '\u001F',
  '\u0080',
  '\u009F',
  // ZWNJ·ZWJ는 본문 금지 집합 밖이지만 빈 본문 규칙을 흔들도록 섞는다.
  '\u200C',
  '\u200D',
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

  it('비어 있지 않은 정규화 결과는 공백·ZWNJ·ZWJ만으로 이뤄지지 않는다', () => {
    fc.assert(
      fc.property(chatString, (s) => {
        const out = normalizeChatText(s)
        return out === '' || !/^[\s\u200C\u200D]*$/u.test(out)
      }),
    )
  })
})

// 이름 금지 문자 지우기 — 명명 새김 정규화(item-rename-stone-memory).
import { stripForbiddenNameChars } from './chatText.js'
describe('stripForbiddenNameChars', () => {
  it.each([
    ['ZWNJ·ZWJ 제거', 'a\u200Cb\u200Dc', 'abc'],
    ['제어문자·양방향 서식·구분자 제거', 'a\u0007\t\u202E\u2028\u2029b', 'ab'],
    ['폭 0·한글 채움 문자 제거', '가\u200B\uFEFF\u3164\u115F나', '가나'],
    ['공백·괄호·색 코드 문자 보존', ' (검) {빨칼} ', ' (검) {빨칼} '],
    ['금지 문자만 있으면 빈 문자열', '\u200D\u200B\n', ''],
    ['빈 문자열 그대로', '', ''],
  ])('%s', (_name, input, expected) => {
    expect(stripForbiddenNameChars(input)).toBe(expected)
  })

  const anyString = fc.oneof(chatString, fc.string({ unit: 'binary' }))
  it('결과에는 이름 금지 문자가 없고 멱등이다', () => {
    fc.assert(
      fc.property(anyString, (s) => {
        const once = stripForbiddenNameChars(s)
        return !containsForbiddenNameChars(once) && stripForbiddenNameChars(once) === once
      }),
    )
  })

  it('금지 문자가 없는 문자열은 그대로다', () => {
    const clean = anyString.filter((s) => !containsForbiddenNameChars(s))
    fc.assert(fc.property(clean, (s) => stripForbiddenNameChars(s) === s))
  })
})
