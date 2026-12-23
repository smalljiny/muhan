import fc from 'fast-check'
import { containsForbiddenNameChars } from 'shared'
import { describe, expect, it } from 'vitest'
import { escapeHiddenChars, nameText } from './opsOutput.js'

/** 이름 찍기(ops-output-hygiene 스펙 §3.1). 숨은 문자는 이스케이프로만 적는다. */

const HIDDEN = [
  // 이름 금지 문자
  { name: '점자 빈칸', char: '\u2800', shown: '\\u2800' },
  { name: '물체 자리', char: '\uFFFC', shown: '\\ufffc' },
  { name: '음표 빈 머리', char: '\u{1D159}', shown: '\\ud834\\udd59' },
  { name: '이집트 문자 배치 기호', char: '\u{13440}', shown: '\\ud80d\\udc40' },
  { name: '거란 소자 채움 문자', char: '\u{16FE4}', shown: '\\ud81b\\udfe4' },
  { name: '변이 선택자', char: '\uFE0F', shown: '\\ufe0f' },
  { name: 'ZWJ', char: '\u200D', shown: '\\u200d' },
  { name: '짝 없는 앞 서로게이트', char: '\uD83D', shown: '\\ud83d' },
  { name: '짝 없는 뒤 서로게이트', char: '\uDE00', shown: '\\ude00' },
  { name: '줄바꿈', char: '\n', shown: '\\u000a' },
  // 금지하지 않지만 전부터 바꾸던 서식 문자
  { name: '아랍 숫자 기호', char: '\u0600', shown: '\\u0600' },
  { name: 'C1 제어 문자', char: '\u009B', shown: '\\u009b' },
  { name: '줄 구분자', char: '\u2028', shown: '\\u2028' },
  { name: '문단 구분자', char: '\u2029', shown: '\\u2029' },
] as const

/** 숨은 문자, 이스케이프처럼 보이는 글자, 임의의 코드 유닛을 섞은 이름. */
const anyName = fc
  .array(
    fc.oneof(
      fc.constantFrom(...HIDDEN.map(({ char }) => char)),
      fc.constantFrom('\\', 'u', '0', '2', '8', '\\u2800', '낭', '\u{1F600}'),
      fc.nat({ max: 0xffff }).map((unit) => String.fromCharCode(unit)),
    ),
    { maxLength: 8 },
  )
  .map((parts) => parts.join(''))

describe('이름의 숨은 문자', () => {
  it.each(HIDDEN)('$name은 코드 유닛마다 이스케이프한다', ({ char, shown }) => {
    expect(escapeHiddenChars(`낭${char}인`)).toBe(`낭${shown}인`)
    expect(nameText(`낭${char}인`)).toBe(`낭${shown}인`)
  })

  it.each(['', '낭인', 'Ronin', '無影', '\u{1F600}', '\u{20BB7}', '"낭 인"'])(
    '보이는 이름 %j은 그대로다',
    (name) => {
      expect(escapeHiddenChars(name)).toBe(name)
      expect(nameText(name)).toBe(name)
    },
  )

  it('이름에 글자 그대로 든 이스케이프는 역슬래시를 늘려 숨은 문자와 구분한다', () => {
    expect(nameText('\\u2800')).toBe('\\\\u2800')
    expect(nameText('\u2800')).toBe('\\u2800')
  })

  it('어떤 이름을 찍어도 금지 문자와 줄 구분자가 남지 않는다', () => {
    fc.assert(
      fc.property(anyName, (name) => {
        const shown = nameText(name)
        expect(containsForbiddenNameChars(shown)).toBe(false)
        expect(shown).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u)
      }),
    )
  })

  it('서로 다른 두 이름은 다르게 찍힌다', () => {
    // 무작위 둘은 거의 겹치지 않으므로, 한쪽이 찍힌 모양을 글자 그대로 담은 이름도 견준다.
    const pair = fc.oneof(
      fc.tuple(anyName, anyName),
      anyName.map((name) => [name, escapeHiddenChars(name)] as const),
      anyName.map((name) => [name, nameText(name)] as const),
    )
    fc.assert(
      fc.property(pair, ([a, b]) => {
        fc.pre(a !== b)
        expect(nameText(a)).not.toBe(nameText(b))
      }),
    )
  })
})
