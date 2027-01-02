/** 세션 쿠키의 이름, 속성, 기간. */

/**
 * 로그인 방법마다의 이름. `__Host-`로 시작하는 쿠키는 브라우저가 같은 호스트의 안전한 응답에서만 받으므로, 하위 도메인이나
 * 평문 HTTP로 남의 세션을 심어 그 계정으로 들어가게 할 수 없다. Secure가 있어야 하는 이름이라 개발용은 쓰지 못한다.
 */
export const SESSION_COOKIE_NAMES = { google: '__Host-session', dev: '__session' } as const

/** 세션의 길이 14일. Firebase 세션 쿠키의 상한이다. */
export const SESSION_MAX_AGE_SEC = 14 * 24 * 60 * 60

/** 로그인 방법마다 발급과 삭제에 함께 쓰는 속성. 개발용이 적은 까닭은 devLoginRoute.ts에 있다. */
const ATTRIBUTES = { google: 'HttpOnly; Secure; SameSite=Strict', dev: 'HttpOnly' } as const

/** 실 로그인으로 발급하는 쿠키의 Set-Cookie 값. */
export function issuedSessionCookie(value: string): string {
  return `${SESSION_COOKIE_NAMES.google}=${value}; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}; ${ATTRIBUTES.google}`
}

/** 개발용 로그인이 발급하는 쿠키의 Set-Cookie 값. */
export function devSessionCookie(value: string): string {
  return `${SESSION_COOKIE_NAMES.dev}=${value}; Path=/; ${ATTRIBUTES.dev}`
}

/** 쿠키를 지우는 Set-Cookie 값. */
export function clearedSessionCookie(kind: 'google' | 'dev'): string {
  return `${SESSION_COOKIE_NAMES[kind]}=; Path=/; Max-Age=0; ${ATTRIBUTES[kind]}`
}
