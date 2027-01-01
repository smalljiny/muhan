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
