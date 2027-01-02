/**
 * 세션 쿠키 검증 seam — DIP 경계 함수 타입.
 *
 * 이 타입이 어댑터와 firebase-admin 사이의 유일한 결합점이다. FirebaseSessionAuthAdapter는
 * 이 함수에만 의존하며 firebase-admin을 직접 import하지 않는다 — 실제 firebase-admin 기반
 * verifier(verifySessionCookie 래핑)는 부팅 시점(Story 7)에 조립돼 어댑터에 주입된다.
 *
 * 계약: 쿠키가 유효하면 계정 UID를 담은 { uid }를 resolve한다. 쿠키가 무효·만료·취소됐거나 사용자가
 * 중지·삭제됐으면 null을 resolve한다. 백엔드에 닿지 못한 것 같은 그 밖의 실패는 reject하며, 어댑터는
 * 그것을 삼키지 않는다(인증 실패가 아니라 장애다).
 */
export type SessionCookieVerifier = (cookie: string) => Promise<{ uid: string } | null>
