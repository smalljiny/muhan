import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { resolvePropertySeed } from '../property/resolvePropertySeed.testutil.js'
import { expectAllSeen } from '../property/expectAllSeen.testutil.js'
import { containsConnectionScheme, escapeHiddenChars, maskedMessage } from './opsOutput.js'

/**
 * 스킴 글자 사이에 숨은 문자가 낀 접속 문자열 가리기. 숨은 문자는 이스케이프로만 적는다. property의 seed와
 * 카운터는 docs/specs/property-testing.md "CI 비-vacuity 카운터"를 따른다.
 */
const RANDOM_RUNS = 500
const SCHEMES = ['mongodb://', 'mongodb+srv://'] as const
const CREDENTIALS = 'opsuser:s3cret@db.example/muhan'
const MASK = '<접속 문자열>'

const HIDDEN = [
  { name: 'U+200B', hidden: '\u200b' },
  { name: 'U+FEFF', hidden: '\ufeff' },
  { name: 'U+202E', hidden: '\u202e' },
  { name: 'U+FE0F', hidden: '\ufe0f' },
  { name: 'U+E0001', hidden: '\u{e0001}' },
  { name: '줄바꿈', hidden: '\n' },
  { name: '탭', hidden: '\t' },
] as const

/** 스킴의 `gap`번째 글자 뒤에 숨은 문자를 끼운다. */
const insertAt = (scheme: string, gap: number, hidden: string): string =>
  scheme.slice(0, gap) + hidden + scheme.slice(gap)

/** 스킴의 글자 사이마다 숨은 문자를 끼운다. */
const insertEverywhere = (scheme: string, hidden: string): string => scheme.split('').join(hidden)

/** 두 스킴과 그 글자 사이 자리의 모든 짝. */
const GAPS = SCHEMES.flatMap((scheme) =>
  Array.from({ length: scheme.length - 1 }, (_, index) => ({ scheme, gap: index + 1 })),
)

const hiddenRunArb = fc
  .array(
    fc.constantFrom(
      ...HIDDEN.map(({ hidden }) => hidden),
      ...['\0', '\r\n', '\u001b', '\u009b', '\u00ad', '\u0600', '\u2028', '\u2800', '\u{e0fff}'],
    ),
    { minLength: 1, maxLength: 3 },
  )
  .map((chars) => chars.join(''))

/** 대소문자를 섞고, 고른 글자 사이마다 숨은 문자를 끼운 스킴. 적어도 한 자리에는 낀다. */
const brokenSchemeArb = fc.constantFrom(...SCHEMES).chain((scheme) =>
  fc
    .tuple(
      fc.array(fc.boolean(), { minLength: scheme.length, maxLength: scheme.length }),
      fc.array(fc.option(hiddenRunArb, { nil: '' }), {
        minLength: scheme.length - 1,
        maxLength: scheme.length - 1,
      }),
      fc.nat({ max: scheme.length - 2 }),
      hiddenRunArb,
    )
    .map(([upper, gaps, forced, run]) =>
      scheme
        .split('')
        .map((char, index) => {
          const cased = upper[index] === true ? char.toUpperCase() : char
          return cased + (index === forced ? run : (gaps[index] ?? ''))
        })
        .join(''),
    ),
)

describe('숨은 문자가 낀 스킴 가리기', () => {
  it('스킴의 어느 글자 사이에 숨은 문자가 끼어도 비밀번호가 남지 않는다(property)', () => {
    fc.assert(
      fc.property(
        brokenSchemeArb,
        fc.constantFrom('', '연결 실패 ', '\u200b앞\n', '😀 "'),
        fc.constantFrom('', ' 끝', '\n끝\u202e'),
        (scheme, before, after) => {
          const result = maskedMessage(new Error(before + scheme + CREDENTIALS + after))

          for (const piece of ['opsuser', 's3cret', 'db.example']) {
            expect(result).not.toContain(piece)
          }
          expect(result).toContain(MASK)
        },
      ),
      { seed: resolvePropertySeed(), numRuns: RANDOM_RUNS },
    )
  })

  it.each(HIDDEN)('$name이 스킴의 어느 글자 사이에 끼어도 앞뒤 글만 남긴다', ({ hidden }) => {
    for (const { scheme, gap } of GAPS) {
      const raw = `실패 ${insertAt(scheme, gap, hidden)}${CREDENTIALS} 끝`

      expect(maskedMessage(raw), `${scheme}의 ${String(gap)}번째 글자 뒤`).toBe(`실패 ${MASK} 끝`)
    }
  })

  it.each(HIDDEN)('$name이 글자 사이마다 끼어도 앞뒤 글만 남긴다', ({ hidden }) => {
    for (const scheme of SCHEMES) {
      expect(maskedMessage(`실패 ${insertEverywhere(scheme, hidden)}${CREDENTIALS} 끝`)).toBe(
        `실패 ${MASK} 끝`,
      )
    }
  })

  it('@가 없으면 숨은 문자가 낀 스킴부터 공백 앞까지 가린다', () => {
    expect(maskedMessage('실패 mongo\u200bdb://opsuser:s3cret 끝')).toBe(`실패 ${MASK} 끝`)
    expect(maskedMessage('실패 mongodb:/\u{e0001}/opsuser:s3cret 끝')).toBe(`실패 ${MASK} 끝`)
  })

  it('스킴 앞의 서로게이트 두 개짜리 글자는 자리를 어긋나게 하지 않는다', () => {
    expect(maskedMessage(`😀\u{e0001}😀 mon\u{e0001}godb://${CREDENTIALS} 😀`)).toBe(
      `😀\\udb40\\udc01😀 ${MASK} 😀`,
    )
  })

  it.each([
    { name: '앞의 것', first: 'mongo\u200bdb://', second: 'mongodb+srv://' },
    { name: '뒤의 것', first: 'mongodb://', second: 'mongodb+s\u{e0001}rv://' },
  ])('접속 문자열 둘 가운데 $name에만 숨은 문자가 끼어도 둘 다 가린다', ({ first, second }) => {
    expect(maskedMessage(`첫째 ${first}${CREDENTIALS} 둘째 ${second}${CREDENTIALS} 끝`)).toBe(
      `첫째 ${MASK} 둘째 ${MASK} 끝`,
    )
  })

  it('스킴만 적힌 안내 문구는 숨은 문자가 끼어도 그대로 두고 드러낸다', () => {
    expect(maskedMessage('use "mongo\u200bdb://", 끝')).toBe('use "mongo\\u200bdb://", 끝')
    expect(maskedMessage('use "mongodb:/\u{e0001}/", 끝')).toBe(
      'use "mongodb:/\\udb40\\udc01/", 끝',
    )
  })

  it('스킴 밖의 숨은 문자는 지우지 않고 코드 표기로 남긴다', () => {
    expect(
      maskedMessage(`실\u200b패\u202e \u{e0001}mongodb://${CREDENTIALS} 끝\ufe0f mongo\u200bdb`),
    ).toBe(`실\\u200b패\\u202e \\udb40\\udc01${MASK} 끝\\ufe0f mongo\\u200bdb`)
  })

  it.each([
    { name: '스킴의 한 자리에 몰린', raw: `mongo${'\u200b'.repeat(210_000)}db://${CREDENTIALS}` },
    {
      name: '스킴의 한 자리에 몰린 서로게이트 두 개짜리',
      raw: `mongo${'\u{e0001}'.repeat(110_000)}db://${CREDENTIALS}`,
    },
    {
      name: '많은 스킴의 글자 사이마다 낀',
      raw: `${insertEverywhere('mongodb://', '\u200b')}${CREDENTIALS} `.repeat(5_000),
    },
    {
      name: '@ 없는 많은 스킴의 글자 사이마다 낀',
      raw: insertEverywhere('mongodb://', '\n').repeat(12_000),
    },
    { name: '끝나지 않은 스킴에 낀', raw: `mongodb${'\u200b'.repeat(20)}`.repeat(8_000) },
  ])('$name 숨은 문자가 많은 20만 자 넘는 입력을 1초 안에 정리한다', ({ raw }) => {
    const startedAt = performance.now()
    const result = maskedMessage(raw)
    const elapsedMs = performance.now() - startedAt

    expect(raw.length).toBeGreaterThan(200_000)
    expect(elapsedMs).toBeLessThan(1000)
    expect(result).not.toContain('opsuser')
    expect(result).not.toContain('s3cret')
  })
})

describe('containsConnectionScheme과 숨은 문자', () => {
  it.each(HIDDEN)('$name이 스킴의 어느 글자 사이에 끼어도 거듭 찾는다', ({ hidden }) => {
    for (const { scheme, gap } of GAPS) {
      const text = `앞 ${insertAt(scheme, gap, hidden)}h`

      expect([1, 2].map(() => containsConnectionScheme(text))).toEqual([true, true])
    }
  })

  it.each(['mongo\u200bdb:/h', 'mongodb\u200b+x://h', 'mongo db://h', '\u200b', '나\u200b래'])(
    '숨은 문자를 빼도 스킴이 아니면 찾지 않는다: %j',
    (text) => {
      expect(containsConnectionScheme(text)).toBe(false)
    },
  )
})

/** 숨은 문자를 무시하기 전의 가리기 규칙 사본. 견주는 데만 쓴다. */
function previousMaskedMessage(message: string): string {
  const nothingToMask = /^(?:["'](?:[\s,.;:)\]}]|$)|\s|$)/
  return message
    .split(/(?=mongodb(?:\+srv)?:\/\/)/i)
    .map((segment) => {
      const scheme = /^mongodb(?:\+srv)?:\/\//i.exec(segment)?.[0]
      if (scheme === undefined) return segment
      const lastAt = segment.lastIndexOf('@')
      if (lastAt === -1 && nothingToMask.test(segment.slice(scheme.length))) return segment
      const tail = segment.slice(lastAt === -1 ? scheme.length : lastAt + 1)
      return MASK + tail.replace(/^\S+/, '')
    })
    .join('')
    .replace(/\s+/g, ' ')
}

/** 보통 공백(U+0020) 아닌 공백. 옛 규칙은 스킴을 찾을 때 이 공백을 건너뛰지 않는다. */
const NON_ASCII_SPACE = /(?! )\p{Zs}/gu

const countPlainSchemes = (text: string): number =>
  text.match(/mongodb(?:\+srv)?:\/\//gi)?.length ?? 0

/** 보통 공백 아닌 공백이 스킴 글자 사이에 낀 글인지 본다. 그 공백을 지우면 스킴이 는다. */
const hasSpacedScheme = (text: string): boolean =>
  countPlainSchemes(text.replace(NON_ASCII_SPACE, '')) !== countPlainSchemes(text)

describe('숨은 문자가 없는 글', () => {
  const pieceArb = fc.oneof(
    { weight: 3, arbitrary: fc.constantFrom(...SCHEMES, 'MongoDB://', 'MONGODB+SRV://') },
    { weight: 2, arbitrary: fc.constantFrom('mongodb', '+srv', ':', '/', '//') },
    { weight: 3, arbitrary: fc.constantFrom('@', '"', "'", ',', '.', ')', '\\') },
    { weight: 3, arbitrary: fc.constantFrom(' ', '  ', '\u00a0', '\u3000') },
    { weight: 2, arbitrary: fc.constantFrom('ops:s3cret', 'h/db', '가', '😀') },
    { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 3 }) },
  )
  const plainTextArb = fc
    .array(pieceArb, { maxLength: 14 })
    .map((pieces) => pieces.join(''))
    .filter((text) => escapeHiddenChars(text) === text)

  it('스킴 글자 사이에 공백이 끼지 않으면 결과가 숨은 문자를 무시하기 전의 규칙과 같다(property)', () => {
    const stats = {
      noScheme: 0,
      noticeKept: 0,
      maskedToAt: 0,
      maskedToSpace: 0,
      twoSchemes: 0,
      spaceOutsideScheme: 0,
    }
    const examples: Array<[string]> = [
      ['연결이  끊겼습니다'],
      ['use "mongodb://", 끝'],
      ['실패 mongodb://ops:my s3cret@h/db 끝'],
      ['실패 mongodb://h/db 끝'],
      ['mongodb://ops:s3cret@h MONGODB+SRV://h 끝'],
      ['실패\u00a0mongodb://ops:s3cret@h/db\u3000끝'],
    ]
    const seed = resolvePropertySeed()
    fc.assert(
      fc.property(plainTextArb, (text) => {
        fc.pre(!hasSpacedScheme(text))
        const result = maskedMessage(text)

        expect(result).toBe(previousMaskedMessage(text))

        const schemes = countPlainSchemes(text)
        const masked = result.includes(MASK)
        if (schemes === 0) stats.noScheme += 1
        if (schemes > 0 && !masked) stats.noticeKept += 1
        if (masked && text.includes('@')) stats.maskedToAt += 1
        if (masked && !text.includes('@')) stats.maskedToSpace += 1
        if (schemes > 1) stats.twoSchemes += 1
        // 낀 글은 위에서 뺐으므로 남은 공백은 모두 스킴 밖에 있다.
        if (schemes > 0 && text.search(NON_ASCII_SPACE) !== -1) stats.spaceOutsideScheme += 1
      }),
      { seed, numRuns: RANDOM_RUNS * 4 + examples.length, examples },
    )
    expectAllSeen(stats, seed)
  })
})
