/** 세션 쿠키의 이름, 속성, 기간. */

/** Firebase Hosting의 세션 쿠키 관례를 따른 이름. */
export const SESSION_COOKIE_NAME = '__session'

/** 세션의 길이 14일. Firebase 세션 쿠키의 상한이다. */
export const SESSION_MAX_AGE_SEC = 14 * 24 * 60 * 60

/** 로그인 방법마다 발급과 삭제에 함께 쓰는 속성. 개발용이 적은 까닭은 devLoginRoute.ts에 있다. */
const ATTRIBUTES = { google: 'HttpOnly; Secure; SameSite=Strict', dev: 'HttpOnly' } as const

/** 실 로그인으로 발급하는 쿠키의 Set-Cookie 값. */
export function issuedSessionCookie(value: string): string {
  return `${SESSION_COOKIE_NAME}=${value}; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}; ${ATTRIBUTES.google}`
}

/** 개발용 로그인이 발급하는 쿠키의 Set-Cookie 값. */
export function devSessionCookie(value: string): string {
  return `${SESSION_COOKIE_NAME}=${value}; Path=/; ${ATTRIBUTES.dev}`
}

/** 쿠키를 지우는 Set-Cookie 값. */
export function clearedSessionCookie(kind: 'google' | 'dev'): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; ${ATTRIBUTES[kind]}`
}
