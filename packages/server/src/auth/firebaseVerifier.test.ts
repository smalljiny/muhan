import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  checkFirebaseAccessToken,
  createFirebaseIssuer,
  createFirebaseVerifier,
} from './firebaseVerifier.js'

const sdk = vi.hoisted(() => ({
  credential: { getAccessToken: vi.fn() },
  initializeApp: vi.fn(),
  verifySessionCookie: vi.fn(),
  verifyIdToken: vi.fn(),
  createSessionCookie: vi.fn(),
}))

vi.mock('firebase-admin/app', () => ({
  applicationDefault: () => sdk.credential,
  getApps: () => [],
  initializeApp: sdk.initializeApp,
}))
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => sdk,
}))

/** 페이로드가 payload인 JWT 꼴의 값. */
function jwtWith(payload: string): string {
  return `e30.${Buffer.from(payload).toString('base64url')}.c2ln`
}

const COOKIE = jwtWith('{"sub":"uid-1"}')

afterEach(() => {
  vi.resetAllMocks()
})

/** 요청과 응답을 달고 오는 SDK의 장애 오류. */
function outage(): Error {
  return Object.assign(new Error('장애'), {
    code: 'app/network-error',
    cause: { response: { config: { data: 'secret' } } },
    httpResponse: { data: 'secret' },
  })
}

/** 코드와 문구는 남고 요청과 응답은 없는 오류로 실패하는지 본다. */
async function expectCleanOutage(call: Promise<unknown>): Promise<void> {
  const error = await call.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(Error)
  expect(error).toMatchObject({ message: '장애', code: 'app/network-error' })
  expect(error).not.toHaveProperty('cause')
  expect(error).not.toHaveProperty('httpResponse')
}

describe('createFirebaseVerifier', () => {
  it('기본 자격증명으로 초기화하고 취소까지 검사해 uid를 돌려준다', async () => {
    sdk.verifySessionCookie.mockResolvedValue({ uid: 'uid-1', sub: 'uid-1' })

    await expect(createFirebaseVerifier('test-project')(COOKIE)).resolves.toEqual({
      uid: 'uid-1',
    })

    expect(sdk.initializeApp).toHaveBeenCalledWith({
      credential: sdk.credential,
      projectId: 'test-project',
    })
    expect(sdk.verifySessionCookie).toHaveBeenCalledWith(COOKIE, true)
  })

  it('거부된 자격이면 null이다', async () => {
    sdk.verifySessionCookie.mockRejectedValue(
      Object.assign(new Error('취소됨'), { code: 'auth/session-cookie-revoked' }),
    )
    await expect(createFirebaseVerifier('test-project')(COOKIE)).resolves.toBeNull()
  })

  // SDK는 이런 값에 코드 없는 오류를 던져 장애와 구별되지 않는다.
  it.each([
    ['JSON이 아닌 페이로드', jwtWith('nope')],
    ['잘린 페이로드', jwtWith('{"sub":"uid')],
    ['null 페이로드', jwtWith('null')],
    ['JWT가 아닌 값', 'garbage'],
    ['빈 값', ''],
  ])('%s이면 SDK를 부르지 않고 null이다', async (_label, cookie) => {
    sdk.verifySessionCookie.mockRejectedValue(new SyntaxError('Unexpected token'))
    await expect(createFirebaseVerifier('test-project')(cookie)).resolves.toBeNull()
    expect(sdk.verifySessionCookie).not.toHaveBeenCalled()
  })

  it('그 밖의 오류는 요청 내용을 떼고 던진다', async () => {
    sdk.verifySessionCookie.mockRejectedValue(outage())
    await expectCleanOutage(createFirebaseVerifier('test-project')(COOKIE))
  })
})

describe('createFirebaseIssuer', () => {
  const ID_TOKEN = jwtWith('{"sub":"uid-1","auth_time":1800000000}')
  const issuer = () => createFirebaseIssuer('test-project')

  it('기본 자격증명으로 초기화하고 취소까지 검사해 발급이 볼 값만 돌려준다', async () => {
    sdk.verifyIdToken.mockResolvedValue({
      uid: 'uid-1',
      email: 'player@example.com',
      auth_time: 1_800_000_000,
      firebase: { sign_in_provider: 'google.com', identities: {} },
    })

    await expect(issuer().verifyIdToken(ID_TOKEN)).resolves.toEqual({
      uid: 'uid-1',
      authTimeSec: 1_800_000_000,
      signInProvider: 'google.com',
    })
    expect(sdk.initializeApp).toHaveBeenCalledWith({
      credential: sdk.credential,
      projectId: 'test-project',
    })
    expect(sdk.verifyIdToken).toHaveBeenCalledWith(ID_TOKEN, true)
  })

  it.each(['auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found'])(
    'ID 토큰 검증이 %s로 실패하면 null이다',
    async (code) => {
      sdk.verifyIdToken.mockRejectedValue(Object.assign(new Error('거부'), { code }))
      await expect(issuer().verifyIdToken(ID_TOKEN)).resolves.toBeNull()
    },
  )

  it.each([
    ['JSON이 아닌 페이로드', jwtWith('nope')],
    ['JWT가 아닌 값', 'garbage'],
  ])('ID 토큰이 %s이면 SDK를 부르지 않고 null이다', async (_label, idToken) => {
    await expect(issuer().verifyIdToken(idToken)).resolves.toBeNull()
    expect(sdk.verifyIdToken).not.toHaveBeenCalled()
  })

  it('ID 토큰 검증의 그 밖의 오류는 요청 내용을 떼고 던진다', async () => {
    sdk.verifyIdToken.mockRejectedValue(outage())
    await expectCleanOutage(issuer().verifyIdToken(ID_TOKEN))
  })

  it('ID 토큰과 기간(ms)으로 쿠키 값을 만든다', async () => {
    sdk.createSessionCookie.mockResolvedValue('cookie-value')
    await expect(issuer().createSessionCookie(ID_TOKEN, 1_209_600_000)).resolves.toBe(
      'cookie-value',
    )
    expect(sdk.createSessionCookie).toHaveBeenCalledWith(ID_TOKEN, { expiresIn: 1_209_600_000 })
  })

  it.each([
    'auth/invalid-id-token',
    'auth/id-token-expired',
    'auth/user-disabled',
    'auth/user-not-found',
  ])('쿠키 생성이 %s로 거부되면 null이다', async (code) => {
    sdk.createSessionCookie.mockRejectedValue(Object.assign(new Error('거부'), { code }))
    await expect(issuer().createSessionCookie(ID_TOKEN, 1_000)).resolves.toBeNull()
  })

  it('쿠키 생성의 그 밖의 오류는 요청 내용을 떼고 던진다', async () => {
    sdk.createSessionCookie.mockRejectedValue(outage())
    await expectCleanOutage(issuer().createSessionCookie(ID_TOKEN, 1_000))
  })
})

describe('checkFirebaseAccessToken', () => {
  it('기본 자격증명으로 접근 토큰을 받고, 실패는 그대로 던진다', async () => {
    sdk.credential.getAccessToken.mockResolvedValueOnce({ access_token: 'fake', expires_in: 1 })
    await expect(checkFirebaseAccessToken()).resolves.toBeUndefined()

    const failure = new Error('받지 못함')
    sdk.credential.getAccessToken.mockRejectedValueOnce(failure)
    await expect(checkFirebaseAccessToken()).rejects.toBe(failure)
  })
})
