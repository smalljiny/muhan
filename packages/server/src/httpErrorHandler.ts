import type { FastifyReply, FastifyRequest } from 'fastify'

/** 요청 잘못으로 난 오류인지 — 400~499의 정수 상태를 단 Error만 해당한다. */
function isClientError(error: unknown): error is Error {
  if (!(error instanceof Error) || !('statusCode' in error)) return false
  const { statusCode } = error
  return (
    typeof statusCode === 'number' &&
    Number.isInteger(statusCode) &&
    statusCode >= 400 &&
    statusCode <= 499
  )
}

/**
 * 처리하지 못한 오류의 응답을 만든다. 서버 오류는 내부 문구가 나가지 않게 500과 고정 본문으로 모으고
 * 원인은 요청 로그에만 남긴다. 로그의 req는 Fastify 기본 직렬화를 거쳐 메서드와 주소는 남고
 * 쿠키와 인증 헤더는 남지 않는다. 요청 오류(400~499)는 Fastify 기본 처리기에 넘긴다.
 * 라우트가 무엇이든 던질 수 있으므로 오류를 unknown으로 받는다.
 */
export function handleHttpError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  if (isClientError(error)) {
    reply.send(error)
    return
  }
  request.log.error({ err: error, req: request }, '처리하지 못한 오류')
  reply.code(500).send({ error: 'internal_error' })
}
