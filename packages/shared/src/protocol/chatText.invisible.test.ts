import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  normalizeChatText,
  containsForbiddenChatChars,
  containsForbiddenNameChars,
  stripForbiddenNameChars,
} from './chatText.js'

/**
 * 이름 금지 집합에 더한 보이지 않는 문자(name-invisible-char-hardening 스펙 §3.1·§3.10).
 * 이름에서는 금지하고, 본문에서는 지우지 않되 이 문자와 공백만 남으면 빈 본문으로 본다.
 */

function label(ch: string): string {
  return `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`
}

// 새로 막는 범위의 양 끝과 가운데 대표, 점자 빈칸(DI가 아님), 거의 보이지 않는 문자.
const NEW_NAME_FORBIDDEN: readonly string[] = [
  '\u034F',
  '\u17B4',
  '\u180B',
  '\u180F',
  '\u2065',
  '\u206A',
  '\u206F',
  '\uFE00',
  '\uFE0F',
  '\uFFF0',
  '\uFFF8',
  '\u{1BCA0}',
  '\u{1D173}',
  '\u{1D17A}',
  '\u{E0000}',
  '\u{E0001}',
  '\u{E007F}',
  '\u{E0100}',
  '\u{E0FFF}',
  '\u2800',
  // 글자 모양이 없거나 거의 없는 문자(stored-name-rule-gaps 스펙 §3.1). DI도 공백도 아니다.
  '\uFFF9',
  '\uFFFB',
  '\uFFFC',
  '\u{110BD}',
  '\u{110CD}',
  '\u{13430}',
  '\u{13438}',
  '\u{13440}',
  '\u{16FE4}', // 거란 소자 채움 문자(stored-family-names 스펙 §3.4)
  '\u{1D159}',
]
const NEW_ROWS = NEW_NAME_FORBIDDEN.map((ch) => [label(ch), ch] as const)

describe('새 이름 금지 문자', () => {
  it.each(NEW_ROWS)('%s는 이름 앞·가운데·뒤 어디에 있어도 금지다', (_name, ch) => {
    expect(containsForbiddenNameChars(`${ch}가람`)).toBe(true)
    expect(containsForbiddenNameChars(`가${ch}람`)).toBe(true)
    expect(containsForbiddenNameChars(`가람${ch}`)).toBe(true)
  })

  it.each(NEW_ROWS)('%s는 이름에서 지운다', (_name, ch) => {
    expect(stripForbiddenNameChars(`${ch}가${ch}람${ch}`)).toBe('가람')
  })

  it.each(NEW_ROWS)('%s는 본문 금지 문자가 아니다', (_name, ch) => {
    expect(containsForbiddenChatChars(`가${ch}`)).toBe(false)
  })

  it.each(NEW_ROWS)('%s만 남은 본문은 빈 본문이다', (_name, ch) => {
    expect(normalizeChatText(ch)).toBe('')
    expect(normalizeChatText(` ${ch} \u200D${ch}`)).toBe('')
  })

  it.each(NEW_ROWS)('%s는 보이는 글자와 함께면 본문에 남는다', (_name, ch) => {
    expect(normalizeChatText(`가${ch}`)).toBe(`가${ch}`)
  })
})

describe('막는 범위 바로 밖의 문자와 보이는 서식 문자', () => {
  const ALLOWED = [
    '\uFFFD',
    '\u{110BC}',
    '\u{110BE}',
    '\u{110CC}',
    '\u{110CE}',
    '\u{1342F}',
    '\u{13441}',
    '\u{16FE3}',
    '\u{16FE5}',
    '\u{1D158}',
    '\u{1D15A}',
    '\u0600',
  ].map((ch) => [label(ch), ch] as const)

  it.each(ALLOWED)('%s는 이름에서 막지도 지우지도 않는다', (_name, ch) => {
    expect(containsForbiddenNameChars(`가${ch}람`)).toBe(false)
    expect(stripForbiddenNameChars(`가${ch}람`)).toBe(`가${ch}람`)
  })
})

describe('비 ASCII 공백', () => {
  const SPACES = ['\u3000', '\u00A0', '\u2007', '\u202F'].map((ch) => [label(ch), ch] as const)

  it.each(SPACES)('%s는 이름에서 허용하고 지우지 않는다', (_name, ch) => {
    expect(containsForbiddenNameChars(`가${ch}람`)).toBe(false)
    expect(stripForbiddenNameChars(`가${ch}람`)).toBe(`가${ch}람`)
  })

  it.each(SPACES)('%s만 있는 본문은 빈 본문이다', (_name, ch) => {
    expect(normalizeChatText(ch)).toBe('')
  })
})

describe('이모지 결합 본문', () => {
  it.each([
    ['변이 선택자 하트', '\u2764\uFE0F'],
    ['ZWJ 가족', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'],
    ['태그 깃발(잉글랜드)', '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'],
  ])('%s는 그대로 보존한다', (_name, text) => {
    expect(normalizeChatText(text)).toBe(text)
  })
})

describe('짝 없는 서로게이트', () => {
  it.each([
    ['상위', '\uDB40'],
    ['하위', '\uDC41'],
  ])('%s 반쪽은 이름에서 금지하고 지운다', (_name, half) => {
    expect(containsForbiddenNameChars(`가${half}람`)).toBe(true)
    expect(stripForbiddenNameChars(`가${half}람`)).toBe('가람')
    expect(containsForbiddenChatChars(half)).toBe(false)
  })

  it('사이의 금지 문자를 지워도 붙어서 새 금지 문자가 되지 않는다', () => {
    expect(stripForbiddenNameChars('가\uDB40\u200E\uDC41')).toBe('가')
  })

  it('짝이 맞는 이모지는 이름에서 남긴다', () => {
    expect(stripForbiddenNameChars('가\u{1F600}')).toBe('가\u{1F600}')
  })
})

describe('유니코드 속성 드리프트', () => {
  // 실패하면 실행 엔진의 유니코드 버전이 바뀐 것이다 — chatText.ts의 DEFAULT_IGNORABLE_CLASS를 갱신한다.
  it('이름 금지 집합은 DI·제어문자·줄·문단 구분자·점자 빈칸·거의 보이지 않는 문자·짝 없는 서로게이트와 정확히 같다', () => {
    const expected =
      /[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cs}\u2028\u2029\u2800\uFFF9-\uFFFC\u{110BD}\u{110CD}\u{13430}-\u{13440}\u{16FE4}\u{1D159}]/u
    const mismatches: string[] = []
    for (let cp = 0; cp <= 0x10ffff; cp += 1) {
      const ch = String.fromCodePoint(cp)
      if (containsForbiddenNameChars(ch) !== expected.test(ch)) mismatches.push(label(ch))
    }
    expect(mismatches).toEqual([])
  })
})

describe('이름 금지 집합 property', () => {
  const piece = fc.oneof(
    fc.constantFrom(...NEW_NAME_FORBIDDEN),
    fc.constantFrom('\n', '\u202E', '\u200B', '\u200C', '\u200D', '\u2028', '\u3000', ' ', '가'),
    fc.constantFrom('\uDB40', '\uDC41'),
    fc.string({ unit: 'binary', maxLength: 4 }),
  )
  const anyString = fc.array(piece, { maxLength: 12 }).map((parts) => parts.join(''))

  it('본문 금지 문자를 담은 문자열은 이름 금지 문자도 담는다', () => {
    fc.assert(
      fc.property(
        anyString,
        (s) => !containsForbiddenChatChars(s) || containsForbiddenNameChars(s),
      ),
    )
  })

  it('지운 결과에는 이름 금지 문자가 없고 멱등이다', () => {
    fc.assert(
      fc.property(anyString, (s) => {
        const once = stripForbiddenNameChars(s)
        const hasNew = NEW_NAME_FORBIDDEN.some((ch) => once.includes(ch))
        return (
          !hasNew && !containsForbiddenNameChars(once) && stripForbiddenNameChars(once) === once
        )
      }),
    )
  })
})
