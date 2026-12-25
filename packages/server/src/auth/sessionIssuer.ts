/**
 * 세션 쿠키 발급 seam. 라우트는 이것만 알고 firebase-admin을 모른다(sessionCookieVerifier와 같은 경계).
 *
 * 두 메서드 모두 거부된 자격이면 null, 그 밖의 실패(장애)는 reject다.
 */
export interface SessionIssuer {
  /** ID 토큰을 취소·중지·삭제까지 검증한다. */
  verifyIdToken(idToken: string): Promise<{
    uid: string
    /** 사용자가 로그인한 시각(epoch 초). 토큰을 새로 고쳐도 그대로다. */
    authTimeSec: number
    /** 로그인 제공자. 구글이면 `google.com`이다. */
    signInProvider: string
  } | null>
  /** ID 토큰을 세션 쿠키 값으로 바꾼다. */
  createSessionCookie(idToken: string, expiresInMs: number): Promise<string | null>
}
