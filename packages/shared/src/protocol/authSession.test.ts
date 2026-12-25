import { describe, expect, it } from 'vitest'
import { authSessionResponseSchema, createAuthSessionRequestSchema } from './index.js'

const GOOGLE = {
  kind: 'google',
  apiKey: 'test-web-key',
  authDomain: 'test-project.example.com',
  projectId: 'test-project',
}

describe('authSessionResponseSchema', () => {
  it.each([
    ['구글 로그인', { authenticated: false, login: GOOGLE }],
    ['개발용 로그인', { authenticated: true, login: { kind: 'dev' } }],
  ])('%s 응답을 그대로 통과시킨다', (_label, response) => {
    expect(authSessionResponseSchema.parse(response)).toEqual(response)
  })

  it.each([
    ['authenticated가 없음', { login: { kind: 'dev' } }],
    ['authenticated가 문자열', { authenticated: 'true', login: { kind: 'dev' } }],
    ['login이 없음', { authenticated: true }],
    ['모르는 로그인 방법', { authenticated: true, login: { kind: 'other' } }],
    ['빈 apiKey', { authenticated: true, login: { ...GOOGLE, apiKey: '' } }],
    ['빈 authDomain', { authenticated: true, login: { ...GOOGLE, authDomain: '' } }],
    ['빈 projectId', { authenticated: true, login: { ...GOOGLE, projectId: '' } }],
    ['구글 설정이 없음', { authenticated: true, login: { kind: 'google' } }],
  ])('%s이면 거부한다', (_label, response) => {
    expect(authSessionResponseSchema.safeParse(response).success).toBe(false)
  })
})

describe('createAuthSessionRequestSchema', () => {
  it('비지 않은 idToken을 통과시킨다', () => {
    expect(createAuthSessionRequestSchema.parse({ idToken: 'token' })).toEqual({ idToken: 'token' })
  })

  it.each([
    ['빈 idToken', { idToken: '' }],
    ['숫자 idToken', { idToken: 1 }],
    ['idToken이 없음', {}],
    ['null', null],
    ['undefined', undefined],
    ['문자열', 'token'],
  ])('%s이면 거부한다', (_label, request) => {
    expect(createAuthSessionRequestSchema.safeParse(request).success).toBe(false)
  })
})
