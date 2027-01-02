import { afterEach, describe, expect, it, vi } from 'vitest'

import { DEV, GOOGLE, stubSessionServer } from '../test/sessionServer.testutil'
import { askSession, requestDevLogin, requestLogout } from './sessionRequests'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('askSession', () => {
  it.each([
    ['개발용', { authenticated: false, login: DEV }],
    ['구글', { authenticated: true, login: GOOGLE }],
  ])('%s 로그인의 응답을 그대로 돌려준다', async (_name, session) => {
    const server = stubSessionServer()
    const asked = askSession()
    await server.respond(200, JSON.stringify(session))

    expect(await asked).toEqual(session)
    expect(server.lines()).toEqual(['GET /auth/session'])
  })

  it.each([
    ['500이면', 500, JSON.stringify({ authenticated: true, login: DEV })],
    ['404면', 404, JSON.stringify({ authenticated: true, login: DEV })],
    ['HTML이면', 200, '<!doctype html>'],
    ['본문이 비었으면', 200, ''],
    ['null이면', 200, 'null'],
    ['login이 없으면', 200, JSON.stringify({ authenticated: true })],
    ['authenticated가 글이면', 200, JSON.stringify({ authenticated: 'true', login: DEV })],
    ['모르는 로그인 방법이면', 200, JSON.stringify({ authenticated: true, login: { kind: 'x' } })],
    [
      '구글 설정이 빠졌으면',
      200,
      JSON.stringify({ authenticated: false, login: { kind: 'google' } }),
    ],
  ])('%s 묻지 못한 것이다', async (_name, status, body) => {
    const server = stubSessionServer()
    const asked = askSession()
    await server.respond(status, body)

    expect(await asked).toBeNull()
  })

  it('네트워크가 끊겼으면 묻지 못한 것이다', async () => {
    const server = stubSessionServer()
    const asked = askSession()
    await server.fail()

    expect(await asked).toBeNull()
  })
})

describe.each([
  ['requestDevLogin', requestDevLogin, 'GET /dev/login', 200],
  ['requestLogout', requestLogout, 'DELETE /auth/session', 204],
] as const)('%s', (_name, request, line, ok) => {
  it('2xx면 참이다', async () => {
    const server = stubSessionServer()
    const requested = request()
    await server.respond(ok)

    expect(await requested).toBe(true)
    expect(server.lines()).toEqual([line])
  })

  it.each([403, 500])('%d이면 거짓이다', async (status) => {
    const server = stubSessionServer()
    const requested = request()
    await server.respond(status)

    expect(await requested).toBe(false)
  })

  it('네트워크가 끊겼으면 거짓이다', async () => {
    const server = stubSessionServer()
    const requested = request()
    await server.fail()

    expect(await requested).toBe(false)
  })
})
