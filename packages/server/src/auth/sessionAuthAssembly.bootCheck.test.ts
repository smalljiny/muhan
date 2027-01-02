import type { Db } from 'mongodb'
import { describe, expect, it, vi } from 'vitest'
import { EnvSchema } from '../config/env.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { FirebaseSessionAuthAdapter } from './firebaseSessionAuthAdapter.js'
import { assembleSessionAuth } from './sessionAuthAssembly.js'
import type { SessionCookieVerifier } from './sessionCookieVerifier.js'
import type { SessionIssuer } from './sessionIssuer.js'

// 실 로그인 경로의 부팅 점검. 조립은 DB를 읽지 않으므로 빈 Db로 충분하다.
const db = {} as Db

const issuer: SessionIssuer = {
  verifyIdToken: () => Promise.resolve(null),
  createSessionCookie: () => Promise.resolve(null),
}

const REAL_ENV = {
  MONGODB_URI: 'mongodb://localhost:27017',
  WS_ALLOWED_ORIGINS: 'http://localhost:5173',
  DEV_LOGIN_ENABLED: 'false',
  FIREBASE_PROJECT_ID: 'test-project',
  FIREBASE_WEB_API_KEY: 'test-web-key',
  FIREBASE_AUTH_DOMAIN: 'test-project.example.com',
}

function makeDeps() {
  const verifier: SessionCookieVerifier = () => Promise.resolve(null)
  const objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
  return {
    accounts: new AccountRepository(db),
    characters: new CharacterRepository(db, objects),
    createVerifier: vi.fn((_projectId: string) => verifier),
    createIssuer: vi.fn((_projectId: string) => issuer),
    checkAccessToken: vi.fn(() => Promise.resolve()),
  }
}

/** 조립이 던진 오류. 던지지 않으면 실패한다. */
async function assemblyError(
  env: Record<string, string | undefined>,
  deps: ReturnType<typeof makeDeps>,
): Promise<Error> {
  try {
    await assembleSessionAuth(EnvSchema.parse(env), deps)
  } catch (error) {
    if (error instanceof Error) return error
    throw error
  }
  throw new Error('조립이 던져야 한다')
}

describe('assembleSessionAuth — 실 로그인 부팅 점검', () => {
  it('설정이 모두 있고 접근 토큰을 받으면, 그 뒤에 verifier를 만들어 조립한다', async () => {
    const deps = makeDeps()

    const result = await assembleSessionAuth(EnvSchema.parse(REAL_ENV), deps)

    expect(result.sessionAuth).toBeInstanceOf(FirebaseSessionAuthAdapter)
    expect(deps.checkAccessToken).toHaveBeenCalledTimes(1)
    expect(deps.createVerifier).toHaveBeenCalledWith('test-project')
    expect(deps.checkAccessToken.mock.invocationCallOrder[0]).toBeLessThan(
      deps.createVerifier.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('세션 라우트에 웹 설정, issuer, 계정 저장소, 현재 시각을 넘긴다', async () => {
    const deps = makeDeps()

    const { sessionRoutes } = await assembleSessionAuth(EnvSchema.parse(REAL_ENV), deps)

    expect(sessionRoutes).toMatchObject({
      kind: 'google',
      webConfig: {
        apiKey: 'test-web-key',
        authDomain: 'test-project.example.com',
        projectId: 'test-project',
      },
    })
    if (sessionRoutes.kind !== 'google') throw new Error('실 로그인이어야 한다')
    expect(sessionRoutes.issuer).toBe(issuer)
    expect(sessionRoutes.accounts).toBe(deps.accounts)
    expect(Math.abs(sessionRoutes.now() - Date.now())).toBeLessThan(5_000)
    expect(deps.createIssuer).toHaveBeenCalledWith('test-project')
  })

  const missingCases = (
    ['FIREBASE_PROJECT_ID', 'FIREBASE_WEB_API_KEY', 'FIREBASE_AUTH_DOMAIN'] as const
  ).flatMap((name) => [
    { name, label: '없으면', value: undefined },
    { name, label: '비면', value: '' },
  ])
  it.each(missingCases)('$name만 $label 이름을 적고 실패한다', async ({ name, value }) => {
    const deps = makeDeps()

    const error = await assemblyError({ ...REAL_ENV, [name]: value }, deps)

    expect(error.message).toContain(name)
    expect(error.message).toContain('필요하다')
    expect(deps.checkAccessToken).not.toHaveBeenCalled()
    expect(deps.createVerifier).not.toHaveBeenCalled()
  })

  it('FIREBASE_AUTH_EMULATOR_HOST가 있으면 실패한다', async () => {
    const deps = makeDeps()

    const error = await assemblyError(
      { ...REAL_ENV, FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099' },
      deps,
    )

    expect(error.message).toContain('FIREBASE_AUTH_EMULATOR_HOST')
    expect(deps.checkAccessToken).not.toHaveBeenCalled()
    expect(deps.createVerifier).not.toHaveBeenCalled()
  })

  it('FIREBASE_AUTH_EMULATOR_HOST가 빈 문자열이면 없는 것과 같다', async () => {
    const config = EnvSchema.parse({ ...REAL_ENV, FIREBASE_AUTH_EMULATOR_HOST: '' })
    await expect(assembleSessionAuth(config, makeDeps())).resolves.toBeDefined()
  })

  it('접근 토큰을 받지 못하면 코드와 볼 곳만 적고 원 오류는 cause에 둔다', async () => {
    const deps = makeDeps()
    const cause = Object.assign(new Error('키 파일의 내용'), { code: 'app/invalid-credential' })
    deps.checkAccessToken.mockRejectedValue(cause)

    const error = await assemblyError(REAL_ENV, deps)

    expect(error.message).toContain('GOOGLE_APPLICATION_CREDENTIALS')
    expect(error.message).toContain('app/invalid-credential')
    expect(error.message).not.toContain('키 파일의 내용')
    expect(error.cause).toBe(cause)
    expect(deps.createVerifier).not.toHaveBeenCalled()
  })

  it.each([
    ['코드 없는 오류', new Error('키 파일의 내용')],
    ['Error가 아닌 값', '키 파일의 내용'],
  ])('접근 토큰 확인이 %s로 실패해도 원 문구를 옮기지 않는다', async (_label, cause) => {
    const deps = makeDeps()
    deps.checkAccessToken.mockRejectedValue(cause)

    const error = await assemblyError(REAL_ENV, deps)

    expect(error.message).toContain('GOOGLE_APPLICATION_CREDENTIALS')
    expect(error.message).not.toContain('키 파일의 내용')
    expect(error.message).not.toContain('undefined')
    expect(error.cause).toBe(cause)
  })
})
