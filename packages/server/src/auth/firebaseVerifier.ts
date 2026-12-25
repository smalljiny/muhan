import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import {
  hasReadablePayload,
  isRejectedCredentialError,
  withoutRequestData,
} from './firebaseAuthError.js'
import type { SessionCookieVerifier } from './sessionCookieVerifier.js'
import type { SessionIssuer } from './sessionIssuer.js'

/**
 * firebase-admin과의 유일한 결합점 — 세션 쿠키 검증(SessionCookieVerifier)과 발급(SessionIssuer)의 구현이다.
 *
 * FirebaseSessionAuthAdapter와 세션 라우트는 두 seam에만 의존하며 firebase-admin을 직접 import하지 않는다
 * (firebase-agnostic 유지). index.ts가 이 팩토리들을 assembleSessionAuth에 주입한다 — firebase-admin
 * import는 이 파일과 index.ts로만 국한한다.
 *
 * 오류를 거부와 장애로 가르는 판단은 firebaseAuthError.ts에 있고 여기는 연결만 한다. 그래서 커버리지에서
 * 제외한다(index.ts와 동일 연결 코드 취급 — vitest.config.ts exclude).
 */

/**
 * default app을 한 번만 초기화한다(모듈 재평가·다중 조립 시 이중 초기화 방지). 취소·중지까지 보는
 * 검사(checkRevoked)는 사용자를 조회하므로 서비스 계정 자격증명이 필요하다. 애플리케이션 기본
 * 자격증명(GOOGLE_APPLICATION_CREDENTIALS)을 쓴다.
 */
function ensureFirebaseApp(projectId: string): void {
  if (getApps().length === 0) {
    initializeApp({ credential: applicationDefault(), projectId })
  }
}

/** 거부된 자격이면 null, 장애면 요청 내용을 뗀 오류를 던진다. */
async function nullIfRejected<T>(call: () => Promise<T>): Promise<T | null> {
  try {
    return await call()
  } catch (error) {
    if (isRejectedCredentialError(error)) return null
    throw withoutRequestData(error)
  }
}

export function createFirebaseVerifier(projectId: string): SessionCookieVerifier {
  ensureFirebaseApp(projectId)
  return async (cookie) => {
    if (!hasReadablePayload(cookie)) return null
    return nullIfRejected(async () => {
      const decoded = await getAuth().verifySessionCookie(cookie, true)
      return { uid: decoded.uid }
    })
  }
}

export function createFirebaseIssuer(projectId: string): SessionIssuer {
  ensureFirebaseApp(projectId)
  return {
    verifyIdToken: async (idToken) => {
      if (!hasReadablePayload(idToken)) return null
      return nullIfRejected(async () => {
        const decoded = await getAuth().verifyIdToken(idToken, true)
        return {
          uid: decoded.uid,
          authTimeSec: decoded.auth_time,
          signInProvider: decoded.firebase.sign_in_provider,
        }
      })
    },
    createSessionCookie: (idToken, expiresInMs) =>
      nullIfRejected(() => getAuth().createSessionCookie(idToken, { expiresIn: expiresInMs })),
  }
}

/** 기본 자격증명으로 접근 토큰을 받을 수 있는지 본다. 받지 못하면 던진다. */
export async function checkFirebaseAccessToken(): Promise<void> {
  await applicationDefault().getAccessToken()
}
