import { describe, expect, it } from 'vitest'
import { EnvSchema } from './env.js'

const REQUIRED = {
  MONGODB_URI: 'mongodb://localhost:27017',
  WS_ALLOWED_ORIGINS: 'http://localhost',
}

describe('EnvSchema — TRUST_PROXY', () => {
  it('없으면 믿지 않는다', () => {
    expect(EnvSchema.parse(REQUIRED).TRUST_PROXY).toBe(false)
  })

  it.each([
    ['true', true],
    ['false', false],
  ])('%s를 boolean으로 바꾼다', (value, expected) => {
    expect(EnvSchema.parse({ ...REQUIRED, TRUST_PROXY: value }).TRUST_PROXY).toBe(expected)
  })

  it.each(['yes', '1', ''])('"%s"는 거부한다', (value) => {
    expect(EnvSchema.safeParse({ ...REQUIRED, TRUST_PROXY: value }).success).toBe(false)
  })
})

describe.each([
  ['HTTP_RATE_CAPACITY', 120],
  ['HTTP_RATE_REFILL_PER_SEC', 2],
] as const)('EnvSchema — %s', (name, fallback) => {
  it('없으면 기본값이다', () => {
    expect(EnvSchema.parse(REQUIRED)[name]).toBe(fallback)
  })

  it('글자를 숫자로 바꾼다', () => {
    expect(EnvSchema.parse({ ...REQUIRED, [name]: '7' })[name]).toBe(7)
  })

  it.each(['0', '-1', '1.5', 'abc', ''])('"%s"는 거부한다', (value) => {
    expect(EnvSchema.safeParse({ ...REQUIRED, [name]: value }).success).toBe(false)
  })
})
