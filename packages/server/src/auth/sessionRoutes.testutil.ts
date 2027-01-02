import type { Account } from 'shared'
import { vi } from 'vitest'
import type { SessionIssuer } from './sessionIssuer.js'
import type { SessionLogin } from './sessionRoutes.js'

/** 테스트의 현재 시각(epoch ms). */
export const NOW_MS = 1_800_000_000_000
export const ID_TOKEN = 'id-token-value'
export const ISSUED_COOKIE = 'issued-cookie-value'
export const UID = 'uid-1'

export const WEB_CONFIG = {
  apiKey: 'test-web-key',
  authDomain: 'test-project.example.com',
  projectId: 'test-project',
}

/** 검증을 통과한, 방금 구글로 로그인한 토큰. */
export const FRESH_TOKEN = {
  uid: UID,
  authTimeSec: NOW_MS / 1000,
  signInProvider: 'google.com',
}

export function accountOf(status: Account['status']): Account {
  return { _id: UID, role: 'player', status, createdAt: new Date(NOW_MS) }
}

/** L1~L7을 모두 통과하는 실 로그인 의존. 테스트마다 막힐 것 하나만 바꾼다. */
export function makeGoogleLogin() {
  const issuer = {
    verifyIdToken: vi.fn<SessionIssuer['verifyIdToken']>().mockResolvedValue(FRESH_TOKEN),
    createSessionCookie: vi
      .fn<SessionIssuer['createSessionCookie']>()
      .mockResolvedValue(ISSUED_COOKIE),
  }
  const findById = vi
    .fn<(id: string) => Promise<Account | null>>()
    .mockResolvedValue(accountOf('active'))
  const now = vi.fn(() => NOW_MS)
  const login = {
    kind: 'google' as const,
    webConfig: WEB_CONFIG,
    issuer,
    accounts: { findById },
    now,
  } satisfies SessionLogin
  return { login, issuer, findById, now }
}
