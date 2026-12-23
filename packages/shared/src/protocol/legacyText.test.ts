import { describe, expect, it } from 'vitest'
import * as protocol from './index.js'
import { legacyBytesSchema, legacyChatTextSchema } from './legacyText.js'

const MAX = 10
const LABEL = '시험 줄'
const TOO_WIDE = '시험 줄이 10바이트를 넘는다'
const FORBIDDEN = '시험 줄에 금지 문자가 있다'

/** 거부 문구 목록. 통과하면 빈 배열이다. */
function messagesOf(schema: ReturnType<typeof legacyBytesSchema>, input: string): string[] {
  const result = schema.safeParse(input)
  return result.success ? [] : result.error.issues.map((issue) => issue.message)
}

describe.each([
  { name: 'legacyBytesSchema', create: legacyBytesSchema },
  { name: 'legacyChatTextSchema', create: legacyChatTextSchema },
])('$name — 폭', ({ create }) => {
  const schema = create(MAX, LABEL)

  it.each([
    ['빈 문자열', ''],
    ['앞뒤 공백', '  가  '],
    ['ASCII 상한', 'a'.repeat(10)],
    ['한글 상한', '가'.repeat(5)],
    ['섞은 상한', '가나다라ab'],
  ])('%s을 그대로 받는다', (_label, text) => {
    expect(schema.parse(text)).toBe(text)
  })

  it.each([
    ['한글', '가가가가가a'],
    ['한글만', '가'.repeat(6)],
  ])('%s 상한 초과는 폭 문구로 거부한다', (_label, text) => {
    expect(messagesOf(schema, text)).toEqual([TOO_WIDE])
  })

  it('ASCII 상한+1은 거부한다', () => {
    expect(schema.safeParse('a'.repeat(11)).success).toBe(false)
  })

  it('글자 수가 상한을 넘으면 폭과 금지 문자를 보지 않고 오류 하나로 끝난다', () => {
    const result = schema.safeParse('가\u0007'.repeat(1000))
    expect(result.error?.issues).toHaveLength(1)
    expect(result.error?.issues[0]?.code).toBe('too_big')
  })

  it.each([[undefined], [null], [1], [['가']]])('문자열이 아닌 %j는 거부한다', (input) => {
    expect(schema.safeParse(input).success).toBe(false)
  })
})

describe('본문 금지 문자', () => {
  const samples = [['a\u0007b'], ['a\nb'], ['a\u202Eb'], ['a\u200Bb']]

  it.each(samples)('legacyChatTextSchema는 %j를 거부한다', (text) => {
    expect(messagesOf(legacyChatTextSchema(MAX, LABEL), text)).toEqual([FORBIDDEN])
  })

  it.each(samples)('legacyBytesSchema는 %j를 받는다', (text) => {
    expect(legacyBytesSchema(MAX, LABEL).parse(text)).toBe(text)
  })
})

describe('배럴', () => {
  it('legacyBytesSchema만 내보낸다', () => {
    expect(protocol).toHaveProperty('legacyBytesSchema', legacyBytesSchema)
    expect(protocol).not.toHaveProperty('legacyChatTextSchema')
  })
})
