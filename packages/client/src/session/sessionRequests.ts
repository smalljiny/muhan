// 세션 요청 — 로그인 여부를 묻고, 개발용으로 로그인하고, 로그아웃한다. 실패는 던지지 않고 값으로 알린다.
import { authSessionResponseSchema, type AuthSessionResponse } from 'shared/protocol'

const SESSION_URL = '/auth/session'

/** 로그인 여부와 로그인 방법. 네트워크 실패, 2xx가 아닌 상태, 약속한 꼴이 아닌 응답은 모두 묻지 못한 것이라 null이다. */
export async function askSession(): Promise<AuthSessionResponse | null> {
  try {
    const response = await fetch(SESSION_URL)
    if (!response.ok) return null
    const body: unknown = await response.json()
    return authSessionResponseSchema.safeParse(body).data ?? null
  } catch {
    // 네트워크 실패이거나 JSON이 아니다.
    return null
  }
}

/** 2xx로 끝났는지. */
async function succeeds(url: string, init?: RequestInit): Promise<boolean> {
  try {
    return (await fetch(url, init)).ok
  } catch {
    return false
  }
}

/** 개발용 세션 쿠키를 받는다. 받았으면 참이다. */
export function requestDevLogin(): Promise<boolean> {
  return succeeds('/dev/login')
}

/** 이 브라우저의 세션 쿠키를 지운다. 지웠으면 참이다. */
export function requestLogout(): Promise<boolean> {
  return succeeds(SESSION_URL, { method: 'DELETE' })
}
