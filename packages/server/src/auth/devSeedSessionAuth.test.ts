import { describe, it, expect } from 'vitest'
import { CHARACTER_NAME_MAX, characterSchema, containsForbiddenNameChars } from 'shared'
import { createSeededAuthAdapter, SEED_ACCOUNT_ID } from './seedSessionAuth.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  createDevSeedAuthAdapter,
  createDevSeedAuthAdapterFromEnv,
  DEV_SEED_CHARACTER,
} from './devSeedSessionAuth.js'

describe('createDevSeedAuthAdapter', () => {
  it('시드 쿠키를 DEV_SEED_ACCOUNT_ID로 검증하는 어댑터를 조립한다', async () => {
    const adapter = createDevSeedAuthAdapter('dev-cookie', 'dev-account-1')

    expect(await adapter.validateSessionCookie('dev-cookie')).toEqual({ accountId: 'dev-account-1' })
  })

  it('알 수 없는 쿠키는 null을 반환한다(유효 쿠키는 시드 쿠키 1개뿐)', async () => {
    const adapter = createDevSeedAuthAdapter('dev-cookie', 'dev-account-1')

    expect(await adapter.validateSessionCookie('other-cookie')).toBeNull()
  })

  it('시드 account에 고정 캐릭터 1개를 심는다', async () => {
    const adapter = createDevSeedAuthAdapter('dev-cookie', 'dev-account-1')

    const chars = await adapter.listCharacters('dev-account-1')
    expect(chars).toHaveLength(1)
    expect(chars[0]).toEqual(DEV_SEED_CHARACTER)
  })

  it('쿠키가 빈 문자열이면 조립을 거부한다(fail-fast)', () => {
    expect(() => createDevSeedAuthAdapter('', 'dev-account-1')).toThrow()
  })

  it('accountId가 빈 문자열이면 조립을 거부한다(fail-fast)', () => {
    expect(() => createDevSeedAuthAdapter('dev-cookie', '')).toThrow()
  })
})

describe('createDevSeedAuthAdapterFromEnv', () => {
  it('env 값에서 시드 쿠키·계정을 읽어 어댑터를 조립한다', async () => {
    const adapter = createDevSeedAuthAdapterFromEnv({
      DEV_SEED_COOKIE: 'env-cookie',
      DEV_SEED_ACCOUNT_ID: 'env-account',
    })

    expect(await adapter.validateSessionCookie('env-cookie')).toEqual({ accountId: 'env-account' })
  })

  it('env 시드 값이 비면 조립을 거부한다(fail-fast)', () => {
    expect(() =>
      createDevSeedAuthAdapterFromEnv({ DEV_SEED_COOKIE: '', DEV_SEED_ACCOUNT_ID: '' }),
    ).toThrow()
  })
})

/**
 * 시드 캐릭터 이름 가드 — 개발·테스트 시드 이름이 캐릭터 이름 상한(CHARACTER_NAME_MAX) 안이고 영속
 * name 스키마·이름 금지 문자 규칙을 통과함을 단언한다. 상한이 좁아지거나 시드가 길어지면 여기서 먼저 깨진다.
 * 운영 배포 전이라 시드 가드가 저장 데이터 점검을 대신한다(#208·#209 미완).
 */
describe('시드 캐릭터 이름 상한 가드', () => {
  it('DEV_SEED_CHARACTER.name이 상한 안이고 영속 name 스키마를 통과한다', () => {
    expect(DEV_SEED_CHARACTER.name.length).toBeLessThanOrEqual(CHARACTER_NAME_MAX)
    expect(characterSchema.shape.name.safeParse(DEV_SEED_CHARACTER.name).success).toBe(true)
    expect(containsForbiddenNameChars(DEV_SEED_CHARACTER.name)).toBe(false)
  })

  it('테스트 시드 이름(무한전사·테스토스)이 상한 안이고 영속 name 스키마를 통과한다', async () => {
    const [seeded] = await createSeededAuthAdapter().listCharacters(SEED_ACCOUNT_ID)
    const names = [seeded?.name, makeCharacter().name]
    expect(names).toEqual(['무한전사', '테스토스'])
    for (const name of names) {
      expect(name?.length).toBeLessThanOrEqual(CHARACTER_NAME_MAX)
      expect(characterSchema.shape.name.safeParse(name).success).toBe(true)
      expect(containsForbiddenNameChars(name ?? '')).toBe(false)
    }
  })
})
