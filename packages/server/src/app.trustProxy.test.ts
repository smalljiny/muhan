import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from './app.js'

const PEER = '10.0.0.5'

describe('buildApp trustProxy', () => {
  let app: FastifyInstance | undefined

  afterEach(async () => {
    await app?.close()
    app = undefined
  })

  async function readIp(
    deps: Parameters<typeof buildApp>[0],
    forwardedFor?: string,
  ): Promise<string> {
    app = buildApp(deps)
    app.get('/test-ip', (request) => Promise.resolve({ ip: request.ip }))
    const res = await app.inject({
      method: 'GET',
      url: '/test-ip',
      remoteAddress: PEER,
      headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor },
    })
    return res.json<{ ip: string }>().ip
  }

  it('참이면 바로 앞이 적은 마지막 주소만 읽는다', async () => {
    expect(await readIp({ trustProxy: true }, '9.9.9.9, 1.1.1.1')).toBe('1.1.1.1')
  })

  it('https로 떠도 같다', async () => {
    expect(await readIp({ trustProxy: true, https: {} }, '9.9.9.9, 1.1.1.1')).toBe('1.1.1.1')
  })

  it('참이어도 머리글이 없으면 연결한 쪽의 주소다', async () => {
    expect(await readIp({ trustProxy: true })).toBe(PEER)
  })

  it('거짓이면 머리글을 믿지 않는다', async () => {
    expect(await readIp({ trustProxy: false }, '9.9.9.9')).toBe(PEER)
  })

  it('주지 않으면 머리글을 믿지 않는다', async () => {
    expect(await readIp(undefined, '9.9.9.9')).toBe(PEER)
  })
})
