/**
 * 부팅 세션 인증 조립 — DEV_LOGIN_ENABLED 플래그로 dev 시드 경로와 Firebase 경로를 분기한다.
 * firebase-admin 결합을 부팅 엔트리로 국한하기 위해 verifier·issuer 팩토리(`deps.createVerifier`,
 * `deps.createIssuer`)와 접근 토큰 확인(`deps.checkAccessToken`)을 주입받는다.
 */
import type { Env } from '../config/env.js'
import type { AccountRepository } from '../repo/accountRepository.js'
import type { CharacterRepository } from '../repo/characterRepository.js'
import { createDevSeedAuthAdapterFromEnv } from './devSeedSessionAuth.js'
import { seedDevCharacter } from './devSeedCharacter.js'
import { errorCodeOf } from './firebaseAuthError.js'
import { FirebaseSessionAuthAdapter } from './firebaseSessionAuthAdapter.js'
import type { SessionAuthPort } from './sessionAuthPort.js'
import type { SessionCookieVerifier } from './sessionCookieVerifier.js'
import type { SessionIssuer } from './sessionIssuer.js'
import type { SessionLogin } from './sessionRoutes.js'

type SessionAuthAssemblyConfig = Pick<
  Env,
  | 'NODE_ENV'
  | 'DEV_LOGIN_ENABLED'
  | 'DEV_SEED_COOKIE'
  | 'DEV_SEED_ACCOUNT_ID'
  | 'FIREBASE_PROJECT_ID'
  | 'FIREBASE_WEB_API_KEY'
  | 'FIREBASE_AUTH_DOMAIN'
  | 'FIREBASE_AUTH_EMULATOR_HOST'
>

type SessionAuthAssemblyDeps = {
  accounts: AccountRepository
  characters: CharacterRepository
  createVerifier: (projectId: string) => SessionCookieVerifier
  createIssuer: (projectId: string) => SessionIssuer
  /** 기본 자격증명으로 접근 토큰을 받아 본다. 받지 못하면 reject한다. 실 로그인 경로만 부른다. */
  checkAccessToken: () => Promise<void>
}

type SessionAuthAssembly = {
  sessionAuth: SessionAuthPort
  /** `/auth/session` 라우트의 로그인 방법과 의존. */
  sessionRoutes: SessionLogin
  devLoginSeedCookie?: string
  devSeedResult?: 'inserted' | 'kept'
}

/** 실 로그인 경로의 필수 설정을 돌려준다. 없거나 비면 throw한다. subject는 조사를 붙인 변수 이름이다. */
function requireSetting(value: string | undefined, subject: string): string {
  if (value === undefined || value.length === 0) {
    throw new Error(`${subject} 필요하다 (DEV_LOGIN_ENABLED=false 프로덕션 세션 인증 경로)`)
  }
  return value
}

/** 접근 토큰을 받지 못하면 까닭을 적어 throw한다. 원 오류의 문구에는 키 파일 내용이 섞일 수 있어 옮기지 않는다. */
async function assertAccessToken(checkAccessToken: () => Promise<void>): Promise<void> {
  try {
    await checkAccessToken()
  } catch (error) {
    const code = errorCodeOf(error)
    throw new Error(
      `Firebase 접근 토큰을 받지 못했다${code === undefined ? '' : ` (${code})`}. GOOGLE_APPLICATION_CREDENTIALS가 서비스 계정 키 파일을 가리키는지 확인한다`,
      { cause: error },
    )
  }
}

/**
 * 실 FirebaseSessionAuthAdapter와 세션 라우트의 의존을 조립한다(DEV_LOGIN off 경로). 설정이나 자격증명이 맞지 않으면
 * throw해 fail-fast한다 — 로그인도 검증도 할 수 없는 서버가 프로덕션에 배포되는 것을 막는다.
 * 어댑터는 주입된 verifier seam에만 의존한다.
 */
async function buildFirebaseSessionAuth(
  config: SessionAuthAssemblyConfig,
  deps: SessionAuthAssemblyDeps,
): Promise<SessionAuthAssembly> {
  const projectId = requireSetting(config.FIREBASE_PROJECT_ID, 'FIREBASE_PROJECT_ID가')
  const apiKey = requireSetting(config.FIREBASE_WEB_API_KEY, 'FIREBASE_WEB_API_KEY가')
  const authDomain = requireSetting(config.FIREBASE_AUTH_DOMAIN, 'FIREBASE_AUTH_DOMAIN이')
  if (config.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error(
      'FIREBASE_AUTH_EMULATOR_HOST를 지워야 한다 (실 로그인 경로에서 서명 없는 토큰을 받아들이게 된다)',
    )
  }
  await assertAccessToken(deps.checkAccessToken)
  const verifier = deps.createVerifier(projectId)
  return {
    sessionAuth: new FirebaseSessionAuthAdapter(verifier, deps.accounts, deps.characters),
    sessionRoutes: {
      kind: 'google',
      webConfig: { apiKey, authDomain, projectId },
      issuer: deps.createIssuer(projectId),
      accounts: deps.accounts,
      now: () => Date.now(),
    },
  }
}

/**
 * 세션 인증 어댑터를 조립한다.
 * - DEV_LOGIN_ENABLED true(dev): dev 시드 어댑터를 먼저 조립해 쿠키·계정 ID를 검증하고, 성공한 뒤에만
 *   시드 캐릭터 문서를 보장한다(없으면 삽입, 있으면 정합 확인). 정합 실패는 호출자로 전파된다.
 * - false(프로덕션): Firebase 어댑터를 조립한다. 시드 쓰기는 일어나지 않는다.
 *
 * dev 경로는 NODE_ENV가 development·test일 때만 조립한다. getConfig()의 같은 게이트와 겹치지만,
 * getConfig()를 거치지 않은 config로 호출돼도 시드 인증·시드 쓰기가 열리지 않게 여기서도 막는다.
 */
export async function assembleSessionAuth(
  config: SessionAuthAssemblyConfig,
  deps: SessionAuthAssemblyDeps,
): Promise<SessionAuthAssembly> {
  if (!config.DEV_LOGIN_ENABLED) {
    return buildFirebaseSessionAuth(config, deps)
  }
  if (config.NODE_ENV !== 'development' && config.NODE_ENV !== 'test') {
    throw new Error('DEV_LOGIN_ENABLED requires NODE_ENV=development or test')
  }
  const sessionAuth = createDevSeedAuthAdapterFromEnv(config)
  const devSeedResult = await seedDevCharacter(deps.characters, config.DEV_SEED_ACCOUNT_ID)
  return {
    sessionAuth,
    sessionRoutes: { kind: 'dev' },
    devLoginSeedCookie: config.DEV_SEED_COOKIE,
    devSeedResult,
  }
}
