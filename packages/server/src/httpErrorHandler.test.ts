import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Fastify, { type FastifyInstance } from 'fastify'
import { buildApp } from './app.js'
import { handleHttpError } from './httpErrorHandler.js'

const INTERNAL_MESSAGE = 'connect ECONNREFUSED mongo-internal:27017'
const INTERNAL_CODE = 'E_INTERNAL_ACCOUNT_STORE'
const FIXED_BODY = '{"error":"internal_error"}'
/** 처리기가 남기는 로그 문구. Fastify 기본 처리기는 오류의 message를 msg로 쓰므로 둘을 가른다. */
const HANDLER_LOG_MESSAGE = '처리하지 못한 오류'
const PINO_ERROR_LEVEL = 50

function internalError(extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(INTERNAL_MESSAGE), { code: INTERNAL_CODE, ...extra })
}

/** 주어진 값을 던지는 라우트를 더하고 그 응답을 돌려준다. */
async function requestThrowing(app: FastifyInstance, thrown: unknown) {
  app.get('/throws', () => {
    throw thrown
  })
  return app.inject({ method: 'GET', url: '/throws' })
}

describe('HTTP 오류 처리기', () => {
  let app: FastifyInstance

  beforeEach(() => {
    app = buildApp()
  })

  afterEach(async () => {
    await app.close()
  })

  describe('서버 오류는 500과 고정 본문이다', () => {
    it.each([
      ['상태가 없는 오류', internalError()],
      ['상태 500을 단 오류', internalError({ statusCode: 500 })],
      ['상태 503을 단 오류', internalError({ statusCode: 503 })],
      ['상태 399를 단 오류', internalError({ statusCode: 399 })],
      ['정수가 아닌 상태를 단 오류', internalError({ statusCode: 400.5 })],
      ['문자열 상태를 단 오류', internalError({ statusCode: '400' })],
      ['헤더를 단 오류', internalError({ headers: { 'x-internal': INTERNAL_MESSAGE } })],
      ['문자열', INTERNAL_MESSAGE],
      ['빈 문자열', ''],
      ['숫자', 400],
      ['null', null],
      ['undefined', undefined],
      ['객체', { message: INTERNAL_MESSAGE, code: INTERNAL_CODE }],
      ['상태 400을 단 객체', { statusCode: 400, message: INTERNAL_MESSAGE, code: INTERNAL_CODE }],
    ])('%s', async (_label, thrown) => {
      const res = await requestThrowing(app, thrown)

      expect(res.statusCode).toBe(500)
      expect(res.body).toBe(FIXED_BODY)
      expect(res.headers['content-type']).toBe('application/json; charset=utf-8')
      const headers = JSON.stringify(res.headers)
      for (const secret of [INTERNAL_MESSAGE, 'mongo-internal', INTERNAL_CODE]) {
        expect(res.body).not.toContain(secret)
        expect(headers).not.toContain(secret)
      }
    })

    it('비동기 라우트의 reject도 같다', async () => {
      app.get('/rejects', () => Promise.reject(internalError()))
      const res = await app.inject({ method: 'GET', url: '/rejects' })

      expect(res.statusCode).toBe(500)
      expect(res.body).toBe(FIXED_BODY)
    })
  })

  describe('상태 400~499를 단 오류는 기본 응답 그대로다', () => {
    it('상태 400의 상태와 message를 그대로 보낸다', async () => {
      const res = await requestThrowing(
        app,
        Object.assign(new Error('잘못된 요청'), { statusCode: 400, code: 'E_BAD' }),
      )

      expect(res.statusCode).toBe(400)
      expect(res.json()).toEqual({
        statusCode: 400,
        code: 'E_BAD',
        error: 'Bad Request',
        message: '잘못된 요청',
      })
    })

    it('경계인 상태 499도 그대로 보낸다', async () => {
      const res = await requestThrowing(app, Object.assign(new Error('끊긴 요청'), { statusCode: 499 }))

      expect(res.statusCode).toBe(499)
      expect(res.json()).toMatchObject({ statusCode: 499, message: '끊긴 요청' })
    })

    it('Fastify가 던지는 본문 해석 오류도 그대로 보낸다', async () => {
      app.post('/echo', () => ({ ok: true }))
      const res = await app.inject({
        method: 'POST',
        url: '/echo',
        headers: { 'content-type': 'application/json' },
        payload: '{',
      })

      expect(res.statusCode).toBe(400)
      expect(res.json()).toMatchObject({ statusCode: 400, code: 'FST_ERR_CTP_INVALID_JSON_BODY' })
    })
  })
})

// buildApp에는 로거를 주입하는 인자가 없어 같은 처리기를 건 앱에서 직렬화된 기록을 본다.
describe('HTTP 오류 처리기의 로그', () => {
  let app: FastifyInstance
  let logs: Array<Record<string, unknown>>

  beforeEach(() => {
    logs = []
    const stream = {
      write: (line: string): void => {
        logs.push(JSON.parse(line) as Record<string, unknown>)
      },
    }
    app = Fastify({ logger: { level: 'error', stream } })
    app.setErrorHandler(handleHttpError)
  })

  afterEach(async () => {
    await app.close()
  })

  it('원래 오류의 message, code, stack을 요청 로그에 error 수준으로 한 번 남긴다', async () => {
    const thrown = internalError({ statusCode: 503 })
    await requestThrowing(app, thrown)

    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      level: PINO_ERROR_LEVEL,
      msg: HANDLER_LOG_MESSAGE,
      err: { message: INTERNAL_MESSAGE, code: INTERNAL_CODE, stack: thrown.stack },
    })
    // reqId가 있으면 앱 로거가 아니라 요청 로거가 남긴 것이다.
    expect(logs[0]).toHaveProperty('reqId')
  })

  it('Error가 아닌 값도 남긴다', async () => {
    await requestThrowing(app, INTERNAL_MESSAGE)

    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ msg: HANDLER_LOG_MESSAGE, err: INTERNAL_MESSAGE })
  })

  it('요청 오류(400~499)는 error 수준으로 남기지 않는다', async () => {
    await requestThrowing(app, Object.assign(new Error('잘못된 요청'), { statusCode: 400 }))

    expect(logs).toEqual([])
  })
})
