import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  cleanGivenNameText,
  containsForbiddenChatChars,
  containsForbiddenNameChars,
  normalizeChatText,
  stripForbiddenChatChars,
  stripForbiddenNameChars,
} from './chatText.js'

/**
 * 이어진 결합 문자를 셋까지만 남기는 규칙(stacked-marks-limit 스펙 §3.1·§3.2). 결합 문자와 보이지 않는 문자는
 * 모두 이스케이프로 적는다.
 */

const ACUTE = '\u0301'
const ZWNJ = '\u200C'
const ZWJ = '\u200D'
const VS16 = '\uFE0F'
/** 깃발에 쓰는 태그 문자 `g`. */
const TAG_G = '\u{E0067}'

const BODY_FUNCTIONS = [
  ['normalizeChatText', normalizeChatText],
  ['stripForbiddenChatChars', stripForbiddenChatChars],
] as const
const ALL_FUNCTIONS = [...BODY_FUNCTIONS, ['cleanGivenNameText', cleanGivenNameText]] as const

/** 코드 포인트를 하나씩 돌며 센 판정 — 구현의 구간 정규식·열거 집합을 쓰지 않는다. */
const isMark = (ch: string): boolean => /^\p{M}$/u.test(ch)
const isIgnorable = (ch: string): boolean => /^\p{Default_Ignorable_Code_Point}$/u.test(ch)

/** 이어진 구간마다 센 결합 문자 수의 최댓값. */
function longestMarkRun(text: string): number {
  let count = 0
  let longest = 0
  for (const ch of text) {
    if (isMark(ch)) count += 1
    else if (!isIgnorable(ch)) count = 0
    longest = Math.max(longest, count)
  }
  return longest
}

/** 구간마다 앞의 결합 문자 셋만 남긴 기대값. */
function keepThreeMarks(text: string): string {
  let count = 0
  let kept = ''
  for (const ch of text) {
    if (isMark(ch)) count += 1
    else if (!isIgnorable(ch)) count = 0
    if (!isMark(ch) || count <= 3) kept += ch
  }
  return kept
}

/** 금지 문자를 코드 포인트 하나씩 지운다. */
const dropForbidden = (text: string, isForbidden: (ch: string) => boolean): string =>
  [...text].filter((ch) => !isForbidden(ch)).join('')

describe.each(ALL_FUNCTIONS)('%s — 이어진 결합 문자', (_name, clean) => {
  it('셋은 그대로 남긴다', () => {
    const text = `a${ACUTE.repeat(3)}b`
    expect(clean(text)).toBe(text)
  })

  it('넷째부터 지운다', () => {
    expect(clean(`a${ACUTE.repeat(4)}b`)).toBe(`a${ACUTE.repeat(3)}b`)
    expect(clean(`a${ACUTE.repeat(60)}b`)).toBe(`a${ACUTE.repeat(3)}b`)
  })

  it('종류가 섞여도 앞의 셋을 남긴다', () => {
    expect(clean('a\u0301\u0302\u20DD\u0303\u0304b')).toBe('a\u0301\u0302\u20DDb')
  })

  it('보통 글자를 만나면 다시 센다', () => {
    const three = ACUTE.repeat(3)
    expect(clean(`a${three}${ACUTE}b${three}${ACUTE}`)).toBe(`a${three}b${three}`)
  })

  it('앞 글자 없이 시작해도 셋까지만 남긴다', () => {
    expect(clean(ACUTE.repeat(5))).toBe(ACUTE.repeat(3))
  })

  it('금지 문자를 지워 이어진 결합 문자도 함께 센다', () => {
    expect(clean(`a${ACUTE.repeat(2)}\u200B${ACUTE.repeat(2)}b`)).toBe(`a${ACUTE.repeat(3)}b`)
  })

  it('빈 문자열은 빈 문자열이다', () => {
    expect(clean('')).toBe('')
  })

  it.each([
    ['풀어 쓴 한글', '한글 무한대전'.normalize('NFD')],
    ['풀어 쓴 베트남어', 'Tiếng Việt ở đường phố'.normalize('NFD')],
    ['태국어', 'ที่นี่ น้ำ ผู้ใหญ่'],
  ])('%s: 바꾸지 않는다', (_label, text) => {
    expect(clean(text)).toBe(text)
  })
})

describe.each(BODY_FUNCTIONS)('%s — 결합 문자 사이의 보이지 않는 문자', (_name, clean) => {
  it.each([
    ['ZWJ', ZWJ],
    ['ZWNJ', ZWNJ],
    ['태그 문자', TAG_G],
  ])('%s를 사이에 끼워도 셋까지만 남기고 끼운 문자는 지우지 않는다', (_label, joiner) => {
    const pair = `${ACUTE}${joiner}`
    expect(clean(`a${pair.repeat(5)}b`)).toBe(`a${pair.repeat(3)}${joiner.repeat(2)}b`)
  })

  it('변이 선택자를 결합 문자로 센다', () => {
    expect(clean(`a${VS16}${ACUTE.repeat(3)}b`)).toBe(`a${VS16}${ACUTE.repeat(2)}b`)
  })

  it.each([
    ['피부색과 연결자가 든 이모지', '👩🏽\u200D🚀 👩🏽\u200D❤\uFE0F\u200D💋\u200D👨🏻'],
    ['가족 이모지', '👨\u200D👩\u200D👧\u200D👦'],
    ['지역 깃발', '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}'],
    ['키캡', '1\uFE0F\u20E3'],
  ])('%s: 바꾸지 않는다', (_label, text) => {
    expect(clean(text)).toBe(text)
  })
})

describe('normalizeChatText — 적용 순서', () => {
  it('제어문자는 공백이 되어 구간을 끊는다', () => {
    const three = ACUTE.repeat(3)
    expect(normalizeChatText(`a${three}\n${three}b`)).toBe(`a${three} ${three}b`)
  })
})

describe('결합 문자를 그대로 두는 함수', () => {
  const stacked = `가${ACUTE.repeat(5)}람`

  it('stripForbiddenNameChars는 이어진 결합 문자를 줄이지 않는다', () => {
    expect(stripForbiddenNameChars(stacked)).toBe(stacked)
    expect(stripForbiddenNameChars(`${stacked}\u200B`)).toBe(stacked)
  })

  it.each([
    ['containsForbiddenChatChars', containsForbiddenChatChars],
    ['containsForbiddenNameChars', containsForbiddenNameChars],
  ])('%s는 이어진 결합 문자를 금지로 보지 않는다', (_name, isForbidden) => {
    expect(isForbidden(`가${ACUTE.repeat(4)}`)).toBe(false)
    expect(isForbidden(`가${ACUTE.repeat(60)}`)).toBe(false)
  })
})

describe('이어진 결합 문자 property', () => {
  const pick = (...chars: string[]) => fc.constantFrom(...chars)
  // 결합 문자가 넷 이상 이어지고 그 사이에 다른 문자가 끼는 입력이 자주 나오게 무게를 준다.
  const unit = fc.oneof(
    { weight: 8, arbitrary: pick(ACUTE, '\u0302', '\u0E48', '\u20DD', '\u034F', VS16) },
    // BMP 밖의 결합 문자 — U+1D165는 뒤의 짝 없는 서로게이트 둘이 붙어도 생긴다.
    { weight: 2, arbitrary: pick('\u{1D165}', '\u{E0100}') },
    { weight: 3, arbitrary: pick(ZWNJ, ZWJ, TAG_G, '\u{E007F}') },
    { weight: 2, arbitrary: pick('\u200B', '\u202E', '\u3164', '\u2028', '\n', '\u0007') },
    { weight: 2, arbitrary: pick('\uD834', '\uDD65', '\uDB40', '\uDC67') },
    { weight: 2, arbitrary: pick('a', '가', '\u1100', '😀', ' ') },
    { weight: 1, arbitrary: fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }) },
  )
  const text = fc.array(unit, { maxLength: 40, size: 'max' }).map((units) => units.join(''))
  const options = { numRuns: 2000 }

  it('생성기는 결합 문자가 넷 이상 이어진 글을 자주 만든다', () => {
    const samples = fc.sample(text, { numRuns: 500, seed: 304 })
    const stacked = samples.filter((s) => longestMarkRun(s) > 3)
    expect(stacked.length).toBeGreaterThan(150)
  })

  it.each(ALL_FUNCTIONS)('%s의 결과는 어느 구간에도 셋을 넘지 않는다', (_name, clean) => {
    fc.assert(
      fc.property(text, (s) => {
        expect(longestMarkRun(clean(s))).toBeLessThanOrEqual(3)
      }),
      options,
    )
  })

  it.each(ALL_FUNCTIONS)('%s를 두 번 적용한 결과는 한 번과 같다', (_name, clean) => {
    fc.assert(
      fc.property(text, (s) => {
        const once = clean(s)
        expect(clean(once)).toBe(once)
      }),
      options,
    )
  })

  it.each([
    ['stripForbiddenChatChars', stripForbiddenChatChars, containsForbiddenChatChars],
    ['cleanGivenNameText', cleanGivenNameText, containsForbiddenNameChars],
  ] as const)('%s는 금지 문자와 넘친 결합 문자만 지운다', (_name, clean, isForbidden) => {
    fc.assert(
      fc.property(text, (s) => {
        expect(clean(s)).toBe(keepThreeMarks(dropForbidden(s, isForbidden)))
      }),
      options,
    )
  })
})
