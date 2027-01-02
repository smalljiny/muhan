import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubSessionServer } from '../test/sessionServer.testutil'
import { requestGoogleLogin } from './sessionRequests'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('requestGoogleLogin', () => {
  it('토큰을 본문에 JSON으로 보내고 204면 받아들여진 것이다', async () => {
    const server = stubSessionServer()
    const requested = requestGoogleLogin('구글이 준 토큰')
    expect(server.lines()).toEqual(['POST /auth/session'])
    expect(server.sent()).toEqual({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken: '구글이 준 토큰' }),
    })
    await server.respond(204)

    expect(await requested).toEqual({ accepted: true })
  })

  it.each([
    [401, 'invalid_token'],
    [403, 'account_banned'],
    [429, 'too_many_requests'],
  ])('%d이면 서버가 적은 까닭 %s를 준다', async (status, reason) => {
    const server = stubSessionServer()
    const requested = requestGoogleLogin('토큰')
    await server.respond(status, JSON.stringify({ error: reason }))

    expect(await requested).toEqual({ accepted: false, reason })
  })

  it.each([
    ['본문이 비었으면', ''],
    ['HTML이면', '<!doctype html>'],
    ['null이면', 'null'],
    ['글이면', '"account_banned"'],
    ['error가 없으면', '{}'],
    ['error가 글이 아니면', '{"error":1}'],
  ])('거부한 응답의 %s 까닭을 모른다', async (_name, body) => {
    const server = stubSessionServer()
    const requested = requestGoogleLogin('토큰')
    await server.respond(500, body)

    expect(await requested).toEqual({ accepted: false, reason: null })
  })

  it('네트워크가 끊겼으면 까닭을 모른다', async () => {
    const server = stubSessionServer()
    const requested = requestGoogleLogin('토큰')
    await server.fail()

    expect(await requested).toEqual({ accepted: false, reason: null })
  })
})
