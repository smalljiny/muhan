import { z } from 'zod'

/**
 * 세션 라우트(`/auth/session`)의 HTTP 계약. 게임 소켓의 와이어가 아니므로 PROTOCOL_VERSION과 무관하다.
 */

/** `GET /auth/session`의 응답. login은 이 서버가 받는 로그인 방법이다. */
export const authSessionResponseSchema = z.object({
  authenticated: z.boolean(),
  login: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('google'),
      apiKey: z.string().min(1),
      authDomain: z.string().min(1),
      projectId: z.string().min(1),
    }),
    z.object({ kind: z.literal('dev') }),
  ]),
})

/** `POST /auth/session`의 본문. */
export const createAuthSessionRequestSchema = z.object({ idToken: z.string().min(1) })

export type AuthSessionResponse = z.infer<typeof authSessionResponseSchema>
export type CreateAuthSessionRequest = z.infer<typeof createAuthSessionRequestSchema>
