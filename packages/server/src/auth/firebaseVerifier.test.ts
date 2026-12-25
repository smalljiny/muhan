import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFirebaseVerifier, checkFirebaseAccessToken } from './firebaseVerifier.js'

const sdk = vi.hoisted(() => ({
  credential: { getAccessToken: vi.fn() },
  initializeApp: vi.fn(),
  verifySessionCookie: vi.fn(),
}))

vi.mock('firebase-admin/app', () => ({
  applicationDefault: () => sdk.credential,
  getApps: () => [],
  initializeApp: sdk.initializeApp,
}))
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ verifySessionCookie: sdk.verifySessionCookie }),
}))

/** 페이로드가 payload인 JWT 꼴의 값. */
function jwtWith(payload: string): string {
  return `e30.${Buffer.from(payload).toString('base64url')}.c2ln`
}

const COOKIE = jwtWith('{"sub":"uid-1"}')

afterEach(() => {
  vi.resetAllMocks()
})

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

  it('그 밖의 오류는 그대로 던진다', async () => {
    const outage = Object.assign(new Error('장애'), { code: 'app/network-error' })
    sdk.verifySessionCookie.mockRejectedValue(outage)
    await expect(createFirebaseVerifier('test-project')(COOKIE)).rejects.toBe(outage)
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
