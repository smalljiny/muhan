import { getConfig } from '../config/env.js'

/**
 * 요청의 Origin이 WS_ALLOWED_ORIGINS에 있는지. 헤더가 없으면 false다(fail-closed).
 * `/game` 업그레이드와 쿠키를 바꾸는 세션 라우트가 함께 쓴다.
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  const { WS_ALLOWED_ORIGINS } = getConfig()
  return origin !== undefined && WS_ALLOWED_ORIGINS.includes(origin)
}
