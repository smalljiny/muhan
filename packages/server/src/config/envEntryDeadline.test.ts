import { describe, expect, it } from 'vitest'
import { EnvSchema } from './env.js'

const REQUIRED = {
  MONGODB_URI: 'mongodb://localhost:27017',
  WS_ALLOWED_ORIGINS: 'http://localhost',
}

describe('EnvSchema — WS_ENTRY_DEADLINE_MS', () => {
  it('없으면 30분이고, 협상 전 제한은 60초 그대로다', () => {
    expect(EnvSchema.parse(REQUIRED)).toMatchObject({
      WS_ENTRY_DEADLINE_MS: 1_800_000,
      WS_SESSION_DEADLINE_MS: 60_000,
    })
  })

  it('글로 적은 수를 받는다', () => {
    expect(EnvSchema.parse({ ...REQUIRED, WS_ENTRY_DEADLINE_MS: '1' }).WS_ENTRY_DEADLINE_MS).toBe(1)
  })

  it.each(['0', '-5', '1.5', '삼십분'])('%s은(는) 거부한다', (value) => {
    expect(EnvSchema.safeParse({ ...REQUIRED, WS_ENTRY_DEADLINE_MS: value }).success).toBe(false)
  })
})
