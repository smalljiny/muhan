import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { hasReadablePayload, isRejectedCredentialError } from './firebaseAuthError.js'
import type { SessionCookieVerifier } from './sessionCookieVerifier.js'

/**
 * firebase-admin 기반 SessionCookieVerifier 팩토리 — 어댑터와 firebase-admin 사이의 유일한 결합점이다.
 *
 * FirebaseSessionAuthAdapter는 SessionCookieVerifier 함수 타입에만 의존하며 firebase-admin을 직접
 * import하지 않는다(firebase-agnostic 유지). index.ts가 이 팩토리를 assembleSessionAuth에 주입하고, 거기서
 * 실 verifier를 만들어 어댑터에 넘긴다 — firebase-admin import는 이 파일과 index.ts로만 국한한다.
 *
 * 초기화 멱등성: getApps().length 가드로 default app을 1회만 initializeApp한다(모듈 재평가·다중 조립 시
 * 이중 초기화 방지). 취소·중지까지 보는 검사(checkRevoked)는 사용자를 조회하므로 서비스 계정 자격증명이
 * 필요하다. 애플리케이션 기본 자격증명(GOOGLE_APPLICATION_CREDENTIALS)을 쓴다.
 *
 * 오류를 거부와 장애로 가르는 판단은 firebaseAuthError.ts에 있고 여기는 연결만 한다. 그래서 커버리지에서
 * 제외한다(index.ts와 동일 연결 코드 취급 — vitest.config.ts exclude).
 */
export function createFirebaseVerifier(projectId: string): SessionCookieVerifier {
  if (getApps().length === 0) {
    initializeApp({ credential: applicationDefault(), projectId })
  }
  return async (cookie: string): Promise<{ uid: string } | null> => {
    if (!hasReadablePayload(cookie)) return null
    try {
      const decoded = await getAuth().verifySessionCookie(cookie, true)
      return { uid: decoded.uid }
    } catch (error) {
      if (isRejectedCredentialError(error)) return null
      throw error
    }
  }
}

/** 기본 자격증명으로 접근 토큰을 받을 수 있는지 본다. 받지 못하면 던진다. */
export async function checkFirebaseAccessToken(): Promise<void> {
  await applicationDefault().getAccessToken()
}
