import { Agent } from 'node:https'
import { deleteApp, initializeApp, type App } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isRejectedCredentialError, withoutRequestData } from './firebaseAuthError.js'

/** firebase-admin 오류처럼 문자열 code를 가진 Error. */
function sdkError(code: string, message = '문구'): Error {
  return Object.assign(new Error(message), { code })
}

describe('isRejectedCredentialError', () => {
  it.each([
    ['만료된 쿠키', 'auth/session-cookie-expired'],
    ['취소된 쿠키', 'auth/session-cookie-revoked'],
    ['만료된 ID 토큰', 'auth/id-token-expired'],
    ['취소된 ID 토큰', 'auth/id-token-revoked'],
    ['쿠키를 만들 때 서버가 거부한 ID 토큰', 'auth/invalid-id-token'],
    ['중지된 사용자', 'auth/user-disabled'],
    ['삭제된 사용자', 'auth/user-not-found'],
  ])('%s(%s)는 거부된 자격이다', (_label, code) => {
    expect(isRejectedCredentialError(sdkError(code))).toBe(true)
  })

  it.each([
    'Decoding Firebase session cookie failed. Make sure you passed the entire string JWT',
    'Firebase session cookie has invalid signature.',
    'verifySessionCookie() expects a session cookie, but was given a custom token.',
    'Decoding Firebase ID token failed. Make sure you passed the entire string JWT',
    'Firebase ID token has incorrect "aud" (audience) claim.',
    'verifyIdToken() expects an ID token, but was given a custom token.',
  ])('argument-error는 자격이 무효라는 문구면 거부된 자격이다: %s', (message) => {
    expect(isRejectedCredentialError(sdkError('auth/argument-error', message))).toBe(true)
  })

  it.each([
    'Error while making request: connect ECONNREFUSED. Error code: ECONNREFUSED',
    'Error fetching public keys for Google certs: Firebase session cookie has 문구가 뒤에 섞임',
    '',
  ])('argument-error라도 다른 문구면 장애다: %s', (message) => {
    expect(isRejectedCredentialError(sdkError('auth/argument-error', message))).toBe(false)
  })

  it.each([
    ['네트워크 오류', sdkError('app/network-error')],
    ['자격증명 오류', sdkError('app/invalid-credential')],
    ['내부 오류', sdkError('auth/internal-error')],
    ['접두사 없는 코드', sdkError('session-cookie-expired')],
    ['코드 없는 오류', new SyntaxError('Unexpected token')],
    ['문자열이 아닌 코드', Object.assign(new Error('문구'), { code: 401 })],
    ['Error가 아닌 문자열', 'auth/session-cookie-expired'],
    ['null', null],
    ['undefined', undefined],
  ])('%s는 거부된 자격이 아니다', (_label, error) => {
    expect(isRejectedCredentialError(error)).toBe(false)
  })
})

describe('withoutRequestData', () => {
  it('코드와 문구만 남기고 요청과 응답을 버린다', () => {
    const original = Object.assign(sdkError('auth/internal-error', '장애 문구'), {
      cause: { response: { config: { data: 'secret' } } },
      httpResponse: { data: 'secret' },
    })
    const cleaned = withoutRequestData(original)

    expect(cleaned).toBeInstanceOf(Error)
    expect(cleaned.message).toBe('장애 문구')
    expect(Object.entries(cleaned)).toEqual([['code', 'auth/internal-error']])
    expect(cleaned.cause).toBeUndefined()
  })

  it('코드가 없으면 문구만 남긴다', () => {
    const cleaned = withoutRequestData(new SyntaxError('문구'))
    expect(cleaned.message).toBe('문구')
    expect(Object.entries(cleaned)).toEqual([])
  })

  it('Error가 아닌 값은 내용을 옮기지 않는다', () => {
    expect(withoutRequestData('secret').message).not.toContain('secret')
  })
})

/** 모든 연결을 거절하는 agent. 네트워크 없이 공개키 요청의 실패를 만든다. */
class RefusingAgent extends Agent {
  override createConnection(): never {
    throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
  }
}

// argument-error의 판정은 SDK의 문구에 기댄다. SDK가 문구를 바꾸면 여기서 깨진다.
describe('isRejectedCredentialError — 실제 firebase-admin 오류', () => {
  const PROJECT_ID = 'test-project'
  let app: App

  beforeAll(() => {
    app = initializeApp(
      { projectId: PROJECT_ID, httpAgent: new RefusingAgent() },
      'firebase-auth-error-test',
    )
  })

  afterAll(async () => {
    await deleteApp(app)
  })

  /** 꼴만 맞고 서명이 가짜인 JWT. */
  function fakeJwt(issuer: string, claims: Record<string, unknown> = {}): string {
    const nowSec = Math.floor(Date.now() / 1000)
    const encode = (value: unknown): string =>
      Buffer.from(JSON.stringify(value)).toString('base64url')
    const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'test-kid' })
    const payload = encode({
      aud: PROJECT_ID,
      iss: `${issuer}/${PROJECT_ID}`,
      sub: 'uid-1',
      iat: nowSec,
      exp: nowSec + 3600,
      ...claims,
    })
    return `${header}.${payload}.${Buffer.from('fake').toString('base64url')}`
  }

  const kinds = [
    {
      kind: '세션 쿠키',
      issuer: 'https://session.firebase.google.com',
      verify: (token: string) => getAuth(app).verifySessionCookie(token, true),
    },
    {
      kind: 'ID 토큰',
      issuer: 'https://securetoken.google.com',
      verify: (token: string) => getAuth(app).verifyIdToken(token, true),
    },
  ]

  /** 검증이 던진 오류. 던지지 않으면 실패한다. */
  async function thrownBy(verification: Promise<unknown>): Promise<unknown> {
    return verification.then(
      () => {
        throw new Error('검증이 던져야 한다')
      },
      (error: unknown) => error,
    )
  }

  it.each(kinds)('$kind: 공개키를 받지 못한 오류는 장애다', async ({ issuer, verify }) => {
    const error = await thrownBy(verify(fakeJwt(issuer)))
    // 코드만으로는 무효와 구별되지 않는다는 전제도 함께 고정한다.
    expect(error).toMatchObject({
      code: 'auth/argument-error',
      message: expect.stringContaining('ECONNREFUSED') as string,
    })
    expect(isRejectedCredentialError(error)).toBe(false)
  })

  it.each(kinds)('$kind: JWT가 아닌 값은 거부된 자격이다', async ({ verify }) => {
    const error = await thrownBy(verify('garbage'))
    expect(error).toMatchObject({ code: 'auth/argument-error' })
    expect(isRejectedCredentialError(error)).toBe(true)
  })

  it.each(kinds)('$kind: 다른 프로젝트의 값은 거부된 자격이다', async ({ issuer, verify }) => {
    const error = await thrownBy(verify(fakeJwt(issuer, { aud: 'other-project' })))
    expect(error).toMatchObject({ code: 'auth/argument-error' })
    expect(isRejectedCredentialError(error)).toBe(true)
  })

  it('쿠키를 만들 때 SDK가 거부한 ID 토큰은 거부된 자격이다', async () => {
    const error = await thrownBy(getAuth(app).createSessionCookie('', { expiresIn: 3_600_000 }))
    expect(error).toMatchObject({ code: 'auth/invalid-id-token' })
    expect(isRejectedCredentialError(error)).toBe(true)
  })
})
