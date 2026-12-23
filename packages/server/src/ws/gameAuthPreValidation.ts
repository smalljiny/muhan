import type { FastifyReply, FastifyRequest } from 'fastify'
import type { SessionAuthPort } from '../auth/sessionAuthPort.js'
import { getConfig } from '../config/env.js'
import type { ConnectionQuota } from './connectionQuota.js'
import { extractSessionCookie } from './cookies.js'

/**
 * `/game` upgrade 게이트 팩토리 — Origin allowlist·세션 쿠키를 검증하는 preValidation 훅을 만든다.
 *
 * 순서(다층 guard): (1) Origin 헤더를 config.WS_ALLOWED_ORIGINS와 대조해 없거나 불일치면 403(fail-closed —
 * 브라우저는 upgrade에 항상 Origin을 싣지만 없는 경우도 명시 거부); (2) `__session` 쿠키를 추출해
 * sessionAuth.validateSessionCookie로 검증, 없거나 무효면 401. 통과하면 확정된 AccountIdentity를
 * req.account에 대입해 소켓 핸들러가 재사용하게 한다.
 *
 * (3) 정원 게이트 — 계정 신원이 확정된 뒤 quota.reserve로 슬롯 1개를 점유한다. 전역 초과는 503, 계정별
 * 초과는 429. reserve는 두 선행 게이트 뒤에 위치해 거부된 Origin·쿠키가 슬롯을 소비하지 않는다(check-then-
 * increment가 같은 동기 스택에서 끝나 overshoot 없음). 성공하면 이 요청 전용 idempotent 반납 클로저를 만들어
 * raw upgrade 소켓의 'close'(abort 포함)와 요청 데코레이션(소켓 핸들러가 ws 'close'에 연결)에 연결한다.
 *
 * async 훅에서 `return reply.code().send()`는 라이프사이클을 단락시켜 upgrade를 완료하지 않는다(거부).
 * 통과 시 undefined를 반환해 라이프사이클을 계속 진행시킨다.
 *
 * 불변식(정원 누수 방어): `reserve`(정원 점유)부터 `releaseOnce` 연결(raw 소켓 'close' + req.releaseQuota 대입)
 * 그리고 그 직후의 `req.raw.socket?.destroyed` 체크까지의 구간은 `await` 없이 완전 동기로 실행되어야 한다.
 * hook 진입 시점(또는 아래 async-gap 참조)에 raw 소켓이 이미 파괴됐으면 Node의 once-only 'close'가 과거에
 * 발생하고 끝나 연결한 리스너가 영영 안 돌므로, 그 already-destroyed 경우를 위한 liveness 체크
 * (`req.raw.socket?.destroyed`)를 release 연결 직후에 두어 놓친 반납을 직접 수행한다(released 플래그가 이중
 * 반납을 차단하므로 살아 있는 소켓에는 무해).
 *
 * async-gap 커버리지: `validateSessionCookie`가 이제 async(`Promise` 반환)라 그 await 도중에 소켓이 파괴될 수
 * 있다. 하지만 그 await는 `reserve` **이전**에 있고, reserve~destroyed-체크 구간은 여전히 완전 동기다. 따라서
 * await 도중 파괴된 소켓은 reserve 시점에는 이미 destroyed=true이므로 destroyed 체크가 그 슬롯을 직접 반납한다
 * (연결한 'close' 리스너가 안 돌아도). 이 async-gap 경로는 회귀 테스트로 고정한다(reserve와 연결 사이에 새 await를
 * 절대 넣지 않는 것이 이 커버리지의 전제다).
 */
export function gameAuthPreValidation(
  sessionAuth: SessionAuthPort,
  quota: ConnectionQuota,
): (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> {
  return async (req, reply) => {
    const config = getConfig()

    // (1) Origin 게이트 — fail-closed.
    const origin = req.headers.origin
    if (origin === undefined || !config.WS_ALLOWED_ORIGINS.includes(origin)) {
      return reply.code(403).send({ error: 'forbidden_origin' })
    }

    // (2) 세션 쿠키 게이트 — __session 없음·무효 모두 401. validateSessionCookie는 이제 async라 await한다.
    // 이 await 도중 소켓이 파괴될 수 있으나, reserve~destroyed 체크 구간은 아래에서 여전히 완전 동기라
    // 그 체크가 await-도중-파괴 경우까지 커버한다(reserve와 연결 사이에 새 await를 넣지 않는다 — 불변식).
    const cookie = extractSessionCookie(req.headers.cookie)
    const identity = cookie === undefined ? null : await sessionAuth.validateSessionCookie(cookie)
    if (identity === null) {
      return reply.code(401).send({ error: 'unauthenticated' })
    }

    req.account = identity

    // (3) 정원 게이트 — 신원이 확정된(accountId를 아는) 지금 슬롯을 점유한다. 거부는 슬롯을 올리지 않으므로
    // (Path 1) 반납할 것이 없다.
    const reservation = quota.reserve(identity.accountId)
    if (!reservation.ok) {
      if (reservation.code === 503) return reply.code(503).send({ error: 'server_busy' })
      return reply.code(429).send({ error: 'too_many_connections' })
    }

    // reserve 성공 직후 이 요청 전용 반납 클로저를 정확히 하나 만든다. released 플래그가 load-bearing이다:
    // 같은 연결의 release가 두 번(raw-close + ws-close) 발생해도 실제 quota.release는 한 번만 돌게 해, 다른
    // 살아 있는 연결의 슬롯을 잘못 반납하는 cap 우회를 막는다(정원 레벨 가드로는 이 per-connection 이중 발생을
    // 구별할 수 없다). 예약한 바로 그 accountId를 캡처한다.
    let released = false
    const releaseOnce = (): void => {
      if (released) return
      released = true
      quota.release(identity.accountId)
    }
    // (Path 3, abort) raw TCP 소켓의 'close'는 handleUpgrade abort(악성 핸드셰이크)에서도 발생한다 — 소켓
    // 핸들러에 도달하지 못하는 누수 경로를 이 연결이 커버한다.
    req.raw.socket?.once('close', releaseOnce)
    // 소켓 핸들러가 ws 'close'에 연결하도록 같은 참조를 요청 데코레이션에 실어 넘긴다.
    req.releaseQuota = releaseOnce
    // 이미 파괴된 소켓이면 'close'는 과거에 한 번 발생하고 끝났으므로 위 리스너가 영영 안 돈다 —
    // 놓친 반납을 여기서 직접 수행한다. releaseOnce의 released 플래그가 이중 반납을 막으므로,
    // 소켓이 실제로 살아 있으면 리스너가 실행되고 이 직접 호출은 무해하게 중복 차단된다.
    if (req.raw.socket?.destroyed) releaseOnce()
    return undefined
  }
}
