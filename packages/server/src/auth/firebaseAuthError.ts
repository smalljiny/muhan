/** Error에 문자열 code가 있으면 그 값. */
export function errorCodeOf(error: unknown): string | undefined {
  if (!(error instanceof Error) || !('code' in error)) return undefined
  return typeof error.code === 'string' ? error.code : undefined
}

/** 쿠키나 ID 토큰이 만료·취소됐거나 그 사용자가 중지·삭제됐음을 뜻하는 코드. */
const REJECTED_CODES: ReadonlySet<string> = new Set([
  'auth/session-cookie-expired',
  'auth/session-cookie-revoked',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
  'auth/user-not-found',
])

/**
 * `auth/argument-error`가 정말 무효한 값을 뜻할 때의 문구.
 * SDK는 공개키를 받지 못한 네트워크 오류도 같은 코드로 던지므로 코드만으로는 장애와 구별되지 않는다.
 */
const INVALID_TOKEN_MESSAGE =
  /^(?:Decoding Firebase (?:session cookie|ID token) failed|Firebase (?:session cookie|ID token) has |(?:verifySessionCookie|verifyIdToken)\(\) expects )/

/**
 * firebase-admin의 검증 오류가 자격의 거부(401)인지 가른다. false면 장애이므로 호출자가 다시 던진다.
 * 모르는 오류는 장애로 본다 — 어느 쪽이든 접속은 막힌다.
 */
export function isRejectedCredentialError(error: unknown): boolean {
  const code = errorCodeOf(error)
  if (code === undefined) return false
  if (code === 'auth/argument-error') return INVALID_TOKEN_MESSAGE.test((error as Error).message)
  return REJECTED_CODES.has(code)
}

/**
 * 토큰의 페이로드가 JSON 객체로 풀리는지 본다. SDK는 풀리지 않는 값에 코드 없는 오류를 던져 장애와 구별되지
 * 않으므로, 부르기 전에 이것으로 거른다. 서명은 보지 않는다.
 */
export function hasReadablePayload(token: string): boolean {
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    )
    return typeof payload === 'object' && payload !== null
  } catch {
    return false
  }
}
