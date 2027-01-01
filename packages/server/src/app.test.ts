import { describe, it, expect, expectTypeOf } from 'vitest'
import { buildApp } from './app.js'
import type { LiveWorldBinding } from './ws/liveWorldBinding.js'

describe('buildApp 로그 수준', () => {
  it('기본은 info이고 logLevel을 주면 그 수준으로 남긴다', async () => {
    const normal = buildApp()
    const verbose = buildApp({ logLevel: 'debug' })

    expect(normal.log.level).toBe('info')
    expect(verbose.log.level).toBe('debug')

    await Promise.all([normal.close(), verbose.close()])
  })
})

describe('buildApp /health', () => {
  it('ping이 true면 200과 {status:"ok", db:"up"}를 반환한다', async () => {
    const app = buildApp({ pingDb: () => Promise.resolve(true) })
    const res = await app.inject({ method: 'GET', url: '/health' })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'ok', db: 'up' })

    await app.close()
  })

  it('ping이 false면 {status:"degraded", db:"down"}를 반환한다', async () => {
    const app = buildApp({ pingDb: () => Promise.resolve(false) })
    const res = await app.inject({ method: 'GET', url: '/health' })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'degraded', db: 'down' })

    await app.close()
  })

  it('ping 의존성이 주입되지 않으면 degraded/down을 반환한다(DB 상태 미상=degraded)', async () => {
    const app = buildApp()
    const res = await app.inject({ method: 'GET', url: '/health' })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'degraded', db: 'down' })

    await app.close()
  })
})

describe('buildApp deps 타입 — 진입 바인딩 인자 제거(#133)', () => {
  it('deps 키에 liveWorld가 없고 liveWorldDeps만 라이브 월드 입구다(은행 입력은 따로 받는다)', () => {
    expectTypeOf<keyof NonNullable<Parameters<typeof buildApp>[0]>>().toEqualTypeOf<
      | 'pingDb'
      | 'https'
      | 'sessionAuth'
      | 'lifecyclePort'
      | 'devLoginSeedCookie'
      | 'liveWorldDeps'
      | 'bankWiringInputs'
      | 'logLevel'
      | 'trustProxy'
      | 'httpRateLimit'
    >()
  })

  it('liveWorld 객체 리터럴은 컴파일 단계에서 거부된다', () => {
    // 타입 경계만 고정한다 — 실행하면 앱이 만들어지므로 호출하지 않는다. 검증 주체는 `@ts-expect-error`다.
    const _rejectedByCompiler = (binding: LiveWorldBinding): void => {
      // @ts-expect-error liveWorld 키는 buildApp deps에서 제거됐다(진입 바인딩은 liveWorldDeps 파생 하나).
      buildApp({ liveWorld: binding })
    }
    expect(typeof _rejectedByCompiler).toBe('function')
  })
})
