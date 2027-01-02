import { afterEach, describe, expect, it, vi } from 'vitest'

import { GOOGLE } from '../test/sessionServer.testutil'
import { connectGoogle } from './googleSdk'

// Firebase SDK를 감싼 모듈이 SDK를 부르는 방법. 실제 SDK는 부르지 않는다.

const sdk = vi.hoisted(() => ({
  app: { name: 'app' },
  auth: { name: 'auth' },
  initializeApp: vi.fn(),
  initializeAuth: vi.fn<(app: unknown, settings: Record<string, unknown>) => unknown>(),
  signInWithPopup:
    vi.fn<
      (
        auth: unknown,
        provider: { setCustomParameters: unknown },
      ) => Promise<{ user: { getIdToken: () => Promise<string> } }>
    >(),
  signOut: vi.fn(),
  setCustomParameters: vi.fn(),
  inMemoryPersistence: { type: 'NONE' },
  browserPopupRedirectResolver: { type: 'resolver' },
}))

vi.mock('firebase/app', () => ({ initializeApp: sdk.initializeApp.mockReturnValue(sdk.app) }))
vi.mock('firebase/auth', () => ({
  initializeAuth: sdk.initializeAuth.mockReturnValue(sdk.auth),
  signInWithPopup: sdk.signInWithPopup,
  signOut: sdk.signOut,
  inMemoryPersistence: sdk.inMemoryPersistence,
  browserPopupRedirectResolver: sdk.browserPopupRedirectResolver,
  GoogleAuthProvider: class {
    setCustomParameters = sdk.setCustomParameters
  },
}))

afterEach(() => {
  vi.clearAllMocks()
})

describe('connectGoogle', () => {
  it('웹 설정 셋으로 앱을 만들고, 상태를 메모리에만 두며 팝업을 쓴다', () => {
    connectGoogle(GOOGLE)

    expect(sdk.initializeApp.mock.calls).toEqual([
      [{ apiKey: 'test-api-key', authDomain: 'login.example.test', projectId: 'test-project' }],
    ])
    expect(sdk.initializeAuth).toHaveBeenCalledTimes(1)
    const [app, settings] = sdk.initializeAuth.mock.calls[0]!
    expect(app).toBe(sdk.app)
    expect(Object.keys(settings).sort()).toEqual(['persistence', 'popupRedirectResolver'])
    expect(settings.persistence).toBe(sdk.inMemoryPersistence)
    expect(settings.popupRedirectResolver).toBe(sdk.browserPopupRedirectResolver)
    expect(sdk.signInWithPopup).not.toHaveBeenCalled()
  })

  it('부른 자리에서 바로 구글 계정을 고르는 팝업을 열고 ID 토큰을 준다', async () => {
    sdk.signInWithPopup.mockResolvedValue({ user: { getIdToken: () => Promise.resolve('토큰') } })
    const signingIn = connectGoogle(GOOGLE).signIn()

    // 기다리지 않고 본다. 앞에 비동기 일이 끼면 브라우저가 팝업을 막을 수 있다.
    expect(sdk.signInWithPopup).toHaveBeenCalledTimes(1)
    const [auth, provider] = sdk.signInWithPopup.mock.calls[0]!
    expect(auth).toBe(sdk.auth)
    expect(provider.setCustomParameters).toHaveBeenCalledWith({ prompt: 'select_account' })
    expect(await signingIn).toBe('토큰')
  })

  it('팝업의 오류를 그대로 던진다', async () => {
    const error = Object.assign(new Error('막힘'), { code: 'auth/popup-blocked' })
    sdk.signInWithPopup.mockRejectedValue(error)

    await expect(connectGoogle(GOOGLE).signIn()).rejects.toBe(error)
  })

  it('같은 auth에서 로그아웃한다', async () => {
    await connectGoogle(GOOGLE).signOut()

    expect(sdk.signOut.mock.calls).toEqual([[sdk.auth]])
  })
})
