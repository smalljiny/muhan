import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { createAuthSessionRequestSchema, type AuthSessionResponse } from 'shared'
import type { AccountRepository } from '../repo/accountRepository.js'
import { extractSessionCookie } from '../ws/cookies.js'
import { isAllowedOrigin } from './allowedOrigin.js'
import { recordIssue, type IssueRecords } from './issueLimit.js'
import type { SessionAuthPort } from './sessionAuthPort.js'
import { clearedSessionCookie, issuedSessionCookie, SESSION_MAX_AGE_SEC } from './sessionCookie.js'
import type { SessionIssuer } from './sessionIssuer.js'

const SESSION_URL = '/auth/session'
const BODY_LIMIT_BYTES = 16 * 1024
/** 쿠키로 바꿀 수 있는, 로그인한 뒤의 시간. 새어 나간 오래된 토큰으로 긴 세션을 얻지 못하게 한다. */
const RECENT_SIGN_IN_MS = 5 * 60_000
const GOOGLE_PROVIDER = 'google.com'

type GoogleLogin = {
  kind: 'google'
  /** 브라우저의 Firebase 초기화에 쓰는 공개 값. */
  webConfig: { apiKey: string; authDomain: string; projectId: string }
  issuer: SessionIssuer
  accounts: Pick<AccountRepository, 'findById'>
  /** 현재 시각(epoch ms). */
  now: () => number
}

/** 이 서버가 받는 로그인 방법. 개발용이면 발급 라우트가 없다. */
export type SessionLogin = { kind: 'dev' } | GoogleLogin

type SessionRoutesDeps = SessionLogin & { sessionAuth: SessionAuthPort }

function forbidCaching(_request: FastifyRequest, reply: FastifyReply, done: () => void): void {
  reply.header('cache-control', 'no-store')
  done()
}

async function requireAllowedOrigin(request: FastifyRequest, reply: FastifyReply) {
  if (isAllowedOrigin(request.headers.origin)) return undefined
  return reply.code(403).send({ error: 'forbidden_origin' })
}

/** `POST` — ID 토큰을 세션 쿠키로 바꾼다. 위에서부터 처음 맞는 조건으로 끝난다. */
function registerIssueRoute(app: FastifyInstance, login: GoogleLogin): void {
  let issueRecords: IssueRecords = new Map()

  app.post(
    SESSION_URL,
    // Origin은 본문을 읽기 전에 본다.
    { onRequest: [forbidCaching, requireAllowedOrigin], bodyLimit: BODY_LIMIT_BYTES },
    async (request, reply) => {
      const body = createAuthSessionRequestSchema.safeParse(request.body)
      if (!body.success) {
        throw Object.assign(new Error('본문이 올바르지 않다'), { statusCode: 400 })
      }
      const { idToken } = body.data

      const token = await login.issuer.verifyIdToken(idToken)
      if (token === null) return reply.code(401).send({ error: 'invalid_token' })

      const nowMs = login.now()
      if (nowMs - token.authTimeSec * 1000 > RECENT_SIGN_IN_MS) {
        return reply.code(401).send({ error: 'recent_sign_in_required' })
      }
      if (token.signInProvider !== GOOGLE_PROVIDER) {
        return reply.code(401).send({ error: 'invalid_token' })
      }

      const limit = recordIssue(issueRecords, token.uid, nowMs)
      issueRecords = limit.records
      if (!limit.allowed) return reply.code(429).send({ error: 'too_many_requests' })

      // 첫 로그인이면 문서가 없다. 계정은 쿠키를 처음 검증할 때 만들어진다.
      const account = await login.accounts.findById(token.uid)
      if (account?.status === 'banned') return reply.code(403).send({ error: 'account_banned' })

      const cookie = await login.issuer.createSessionCookie(idToken, SESSION_MAX_AGE_SEC * 1000)
      if (cookie === null) return reply.code(401).send({ error: 'invalid_token' })
      return reply.code(204).header('set-cookie', issuedSessionCookie(cookie)).send()
    },
  )
}

/** 세션 쿠키를 확인하고, 발급하고, 지우는 `/auth/session` 라우트를 붙인다. */
export function registerSessionRoutes(app: FastifyInstance, deps: SessionRoutesDeps): void {
  const login: AuthSessionResponse['login'] =
    deps.kind === 'google' ? { kind: 'google', ...deps.webConfig } : { kind: 'dev' }

  app.get(
    SESSION_URL,
    { onRequest: forbidCaching },
    async (request): Promise<AuthSessionResponse> => {
      const cookie = extractSessionCookie(request.headers.cookie, deps.sessionAuth.cookieName)
      const identity =
        cookie === undefined ? null : await deps.sessionAuth.validateSessionCookie(cookie)
      return { authenticated: identity !== null, login }
    },
  )

  app.delete(
    SESSION_URL,
    { onRequest: [forbidCaching, requireAllowedOrigin] },
    async (_request, reply) =>
      reply.code(204).header('set-cookie', clearedSessionCookie(deps.kind)).send(),
  )

  if (deps.kind === 'google') registerIssueRoute(app, deps)
}
