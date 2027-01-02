import { describe, expect, it } from 'vitest'
import { EnvSchema } from './env.js'

const REQUIRED = {
  MONGODB_URI: 'mongodb://localhost:27017',
  WS_ALLOWED_ORIGINS: 'http://localhost',
}

describe('EnvSchema — Firebase 설정', () => {
  it('웹 설정과 에뮬레이터 주소는 없어도 파싱된다', () => {
    const config = EnvSchema.parse(REQUIRED)
    expect(config.FIREBASE_WEB_API_KEY).toBeUndefined()
    expect(config.FIREBASE_AUTH_DOMAIN).toBeUndefined()
    expect(config.FIREBASE_AUTH_EMULATOR_HOST).toBeUndefined()
  })

  it('있으면 그대로 통과시킨다', () => {
    const firebase = {
      FIREBASE_WEB_API_KEY: 'test-web-key',
      FIREBASE_AUTH_DOMAIN: 'test-project.example.com',
      FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099',
    }
    expect(EnvSchema.parse({ ...REQUIRED, ...firebase })).toMatchObject(firebase)
  })
})
