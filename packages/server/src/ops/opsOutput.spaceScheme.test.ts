import { describe, expect, it } from 'vitest'
import {
  containsConnectionScheme,
  escapeHiddenChars,
  maskedMessage,
  nameText,
} from './opsOutput.js'

/**
 * 스킴 글자 사이에 보통 공백(U+0020) 아닌 공백이 낀 접속 문자열 가리기. 공백은 이스케이프로만 적는다.
 * 숨은 문자가 낀 경우는 `opsOutput.hiddenScheme.test.ts`가 본다.
 */
const SCHEMES = ['mongodb://', 'mongodb+srv://'] as const
const CREDENTIALS = 'opsuser:s3cret@db.example/muhan'
const MASK = '<접속 문자열>'

/** 유니코드 분류 `Zs`에서 보통 공백을 뺀 전부. */
const SPACES = [
  { name: 'U+00A0', space: '\u00a0' },
  { name: 'U+1680', space: '\u1680' },
  { name: 'U+2000', space: '\u2000' },
  { name: 'U+2001', space: '\u2001' },
  { name: 'U+2002', space: '\u2002' },
  { name: 'U+2003', space: '\u2003' },
  { name: 'U+2004', space: '\u2004' },
  { name: 'U+2005', space: '\u2005' },
  { name: 'U+2006', space: '\u2006' },
  { name: 'U+2007', space: '\u2007' },
  { name: 'U+2008', space: '\u2008' },
  { name: 'U+2009', space: '\u2009' },
  { name: 'U+200A', space: '\u200a' },
  { name: 'U+202F', space: '\u202f' },
  { name: 'U+205F', space: '\u205f' },
  { name: 'U+3000', space: '\u3000' },
] as const

/** 스킴의 `gap`번째 글자 뒤에 공백을 끼운다. */
const insertAt = (scheme: string, gap: number, space: string): string =>
  scheme.slice(0, gap) + space + scheme.slice(gap)

/** 스킴의 글자 사이마다 공백을 끼운다. */
const insertEverywhere = (scheme: string, space: string): string => scheme.split('').join(space)

/** 두 스킴과 그 글자 사이 자리의 모든 짝. */
const GAPS = SCHEMES.flatMap((scheme) =>
  Array.from({ length: scheme.length - 1 }, (_, index) => ({ scheme, gap: index + 1 })),
)

const codePointName = (char: string): string =>
  `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`

describe('공백 문자 목록', () => {
  it('실행 중인 Node의 Zs에서 보통 공백을 뺀 것과 같다', () => {
    const actual = Array.from({ length: 0x110000 }, (_, code) => String.fromCodePoint(code))
      .filter((char) => char !== ' ' && /\p{Zs}/u.test(char))
      .map(codePointName)

    expect(SPACES.map(({ space }) => codePointName(space))).toEqual(actual)
    expect(SPACES.map(({ name }) => name)).toEqual(actual)
  })
})

describe('보통 공백 아닌 공백이 낀 스킴 가리기', () => {
  it.each(SPACES)('$name이 스킴의 어느 글자 사이에 끼어도 앞뒤 글만 남긴다', ({ space }) => {
    for (const { scheme, gap } of GAPS) {
      const raw = `실패 ${insertAt(scheme, gap, space)}${CREDENTIALS} 끝`

      expect(maskedMessage(raw), `${scheme}의 ${String(gap)}번째 글자 뒤`).toBe(`실패 ${MASK} 끝`)
    }
  })

  it.each(SPACES)('$name이 글자 사이마다 끼어도 앞뒤 글만 남긴다', ({ space }) => {
    for (const scheme of SCHEMES) {
      expect(maskedMessage(`실패 ${insertEverywhere(scheme, space)}${CREDENTIALS} 끝`)).toBe(
        `실패 ${MASK} 끝`,
      )
    }
  })

  it.each([
    { name: '한 자리에 이어서', scheme: 'mongo\u200b\u00a0\u{e0001}\u3000db://' },
    { name: '서로 다른 자리에', scheme: 'mo\u00a0ngo\u200bdb\n+s\u3000rv:/\u{e0001}/' },
    { name: '대소문자를 섞은 스킴에', scheme: 'Mon\u2003GoDB\ufeff:\u202f//' },
  ])('숨은 문자와 $name 섞여도 앞뒤 글만 남긴다', ({ scheme }) => {
    expect(maskedMessage(`실패 ${scheme}${CREDENTIALS} 끝`)).toBe(`실패 ${MASK} 끝`)
    expect(containsConnectionScheme(scheme)).toBe(true)
  })

  it('@가 없으면 공백이 낀 스킴부터 스킴 뒤의 공백 앞까지 가린다', () => {
    expect(maskedMessage('실패 mongo\u00a0db://opsuser:s3cret 끝')).toBe(`실패 ${MASK} 끝`)
    expect(maskedMessage('실패 mongodb:/\u3000/opsuser:s3cret\u3000끝')).toBe(`실패 ${MASK} 끝`)
  })

  it.each([
    { name: '앞의 것', first: 'mongo\u00a0db://', second: 'mongodb+srv://' },
    { name: '뒤의 것', first: 'mongodb://', second: 'mongodb+s\u3000rv://' },
  ])('접속 문자열 둘 가운데 $name에만 공백이 끼어도 둘 다 가린다', ({ first, second }) => {
    expect(maskedMessage(`첫째 ${first}${CREDENTIALS} 둘째 ${second}${CREDENTIALS} 끝`)).toBe(
      `첫째 ${MASK} 둘째 ${MASK} 끝`,
    )
  })

  it('스킴만 적힌 안내 문구는 그대로 두고 낀 공백은 하나로 줄이며 숨은 문자만 드러낸다', () => {
    expect(maskedMessage('use "mongo\u00a0\u3000db://", 끝')).toBe('use "mongo db://", 끝')
    expect(maskedMessage('use "mongo\u200bdb:/\u3000/", 끝')).toBe('use "mongo\\u200bdb:/ /", 끝')
  })

  it.each(SPACES)('스킴 밖의 $name은 코드 표기 없이 보통 공백 하나로 준다', ({ space }) => {
    expect(maskedMessage(`연결${space}${space}실패`)).toBe('연결 실패')
    expect(maskedMessage(`실패${space}mongodb://${CREDENTIALS}${space}${space}끝${space}말`)).toBe(
      `실패 ${MASK} 끝 말`,
    )
  })

  it.each(SPACES)('이름에 든 $name은 숨은 문자로 드러내지 않고 그대로 둔다', ({ space }) => {
    const name = `가${space}나`

    expect(nameText(name)).toBe(name)
    expect(escapeHiddenChars(name)).toBe(name)
  })

  it('보통 공백이 낀 스킴은 가리지 않는다', () => {
    for (const { scheme, gap } of GAPS) {
      const raw = `앞 ${insertAt(scheme, gap, ' ')}h 끝`

      expect(maskedMessage(raw)).toBe(raw)
    }
  })

  it.each([
    { name: '스킴의 한 자리에 몰린', raw: `mongo${'\u00a0'.repeat(210_000)}db://${CREDENTIALS}` },
    {
      name: '많은 스킴의 글자 사이마다 낀',
      raw: `${insertEverywhere('mongodb://', '\u3000')}${CREDENTIALS} `.repeat(5_000),
    },
    {
      name: '@ 없는 많은 스킴의 글자 사이마다 낀',
      raw: `${insertEverywhere('mongodb://', '\u00a0')}opsuser:s3cret `.repeat(7_000),
    },
    { name: '끝나지 않은 스킴에 낀', raw: `mongodb${'\u00a0'.repeat(20)}`.repeat(8_000) },
  ])('$name 공백이 많은 20만 자 넘는 입력을 1초 안에 정리한다', ({ raw }) => {
    const startedAt = performance.now()
    const result = maskedMessage(raw)
    const elapsedMs = performance.now() - startedAt

    expect(raw.length).toBeGreaterThan(200_000)
    expect(elapsedMs).toBeLessThan(1000)
    expect(result).not.toContain('opsuser')
    expect(result).not.toContain('s3cret')
  })
})

describe('containsConnectionScheme과 공백', () => {
  it.each(SPACES)('$name이 스킴의 어느 글자 사이에 끼어도 거듭 찾는다', ({ space }) => {
    for (const { scheme, gap } of GAPS) {
      const text = `앞 ${insertAt(scheme, gap, space)}h`

      expect([1, 2].map(() => containsConnectionScheme(text))).toEqual([true, true])
    }
  })

  it.each(SPACES)('$name이 글자 사이마다 끼어도 찾는다', ({ space }) => {
    for (const scheme of SCHEMES) {
      expect(containsConnectionScheme(insertEverywhere(scheme, space))).toBe(true)
    }
  })

  it('보통 공백이 스킴의 어느 글자 사이에 끼어도 찾지 않는다', () => {
    for (const { scheme, gap } of GAPS) {
      expect(containsConnectionScheme(`앞 ${insertAt(scheme, gap, ' ')}h`)).toBe(false)
    }
  })

  it.each([
    'mongo\u00a0db:/h',
    'mongodb\u3000+x://h',
    'mongo\u00a0 db://h',
    '\u00a0',
    '나\u3000래',
  ])('공백을 빼도 스킴이 아니면 찾지 않는다: %j', (text) => {
    expect(containsConnectionScheme(text)).toBe(false)
  })
})
