import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import type { Db } from 'mongodb'
import { characterSchema, type Character } from 'shared'
import { AccountRepository } from '../repo/accountRepository.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { seedDailyUses, seedVitals } from '../repo/characterBackfill.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { FirebaseSessionAuthAdapter } from './firebaseSessionAuthAdapter.js'
import type { SessionCookieVerifier } from './sessionCookieVerifier.js'
import { OwnershipError } from './sessionAuthPort.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { composeCharacterFlags } from '../character/flags.js'
import { F_ISSET, PCHAOS } from '../world/hexFlags.js'

/** 테스트용 유효 Character 팩토리 — characterRepository 픽스처와 동일 shape. */
function makeCharacter(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '타이',
    class: 1,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 100,
    currentRoom: 1,
    level: 1,
    hpCurrent: 55,
    mpCurrent: 40,
    experience: 0,
    // v5 spell store 시드(빈 지식 비트마스크·realm [0,0,0,0]) — Character required 필드 충족.
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 3,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    // v7 완치 일일 카운터 — Character required 필드 충족.
    dailyUses: seedDailyUses(1),
    ...overrides,
  }
}

describe('FirebaseSessionAuthAdapter (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let accounts: AccountRepository
  let characters: CharacterRepository
  let adapter: FirebaseSessionAuthAdapter
  // 제어 가능한 fake verifier — 각 테스트가 동작을 갈아끼운다.
  let verifierImpl: SessionCookieVerifier
  const verifier: SessionCookieVerifier = (cookie) => verifierImpl(cookie)
  // upsert 호출 횟수를 세는 spy — dedup 비-공허 검증용.
  let upsertSpy: MockInstance<AccountRepository['upsert']>

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_firebase_session_auth_test')
    db = harness.db
    accounts = new AccountRepository(db)
    const objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    characters = new CharacterRepository(db, objects)
    await accounts.init()
    await objects.init()
    await characters.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('accounts').deleteMany({})
    await db.collection('characters').deleteMany({})
    // 기본 verifier: 'good-cookie'만 유효.
    verifierImpl = (cookie) =>
      Promise.resolve(cookie === 'good-cookie' ? { uid: 'uid-1' } : null)
    upsertSpy = vi.spyOn(accounts, 'upsert')
    adapter = new FirebaseSessionAuthAdapter(verifier, accounts, characters)
  })

  afterEach(() => {
    upsertSpy.mockRestore()
  })

  describe('validateSessionCookie', () => {
    it('유효 쿠키 → uid를 accountId로 반환한다', async () => {
      const identity = await adapter.validateSessionCookie('good-cookie')
      expect(identity).toEqual({ accountId: 'uid-1' })
    })

    it('무효 쿠키(verifier null) → null을 반환한다', async () => {
      const identity = await adapter.validateSessionCookie('bad-cookie')
      expect(identity).toBeNull()
    })

    it('verifier가 throw하면 → 삼키지 않고 그대로 전파한다(장애는 인증 실패가 아니다)', async () => {
      const outage = new Error('Firebase에 닿지 못함')
      verifierImpl = () => Promise.reject(outage)
      await expect(adapter.validateSessionCookie('good-cookie')).rejects.toBe(outage)
      expect(upsertSpy).not.toHaveBeenCalled()
    })

    it('최초 validate는 accounts.upsert로 계정을 생성한다', async () => {
      await adapter.validateSessionCookie('good-cookie')
      const account = await accounts.findById('uid-1')
      expect(account).not.toBeNull()
      expect(account?._id).toBe('uid-1')
      expect(upsertSpy).toHaveBeenCalledTimes(1)
    })

    it('동일 accountId 재validate는 upsert를 반복하지 않는다(dedup)', async () => {
      await adapter.validateSessionCookie('good-cookie')
      await adapter.validateSessionCookie('good-cookie')
      expect(upsertSpy).toHaveBeenCalledTimes(1)
    })

    it('upsert가 실패하면 dedup 캐시에 남지 않고 다음 validate에서 재시도한다(캐시 오염 방지)', async () => {
      // 첫 upsert를 강제 실패시킨다 — 실패한 accountId가 "seen"으로 캐시되면 영영 재upsert 안 되므로,
      // 실패는 캐시에 남지 않아야 한다. 인프라 실패는 auth 실패(null)로 삼켜지지 않고 전파된다.
      upsertSpy.mockRejectedValueOnce(new Error('일시적 DB 오류'))
      await expect(adapter.validateSessionCookie('good-cookie')).rejects.toThrow('일시적 DB 오류')
      // 재시도: 이번엔 upsert가 성공해야 하고(캐시 미오염), 계정이 실제로 생성된다.
      const identity = await adapter.validateSessionCookie('good-cookie')
      expect(identity).toEqual({ accountId: 'uid-1' })
      expect(upsertSpy).toHaveBeenCalledTimes(2)
      expect(await accounts.findById('uid-1')).not.toBeNull()
    })
  })

  describe('listCharacters', () => {
    it('매핑된 요약(characterId=_id, level=1)을 반환하고 삭제된 캐릭터는 제외한다', async () => {
      await characters.insert(makeCharacter({ _id: 'c1', name: '가', accountId: 'uid-1', class: 3, race: 4 }))
      await characters.insert(makeCharacter({ _id: 'c2', name: '나', accountId: 'uid-1' }))
      await characters.insert(
        makeCharacter({
          _id: 'c3',
          name: '무덤',
          accountId: 'uid-1',
          status: 'deleted',
          deletedAt: new Date(),
        }),
      )
      await characters.insert(makeCharacter({ _id: 'c4', name: '남', accountId: 'other' }))

      const summaries = await adapter.listCharacters('uid-1')
      expect(summaries.map((s) => s.characterId).sort()).toEqual(['c1', 'c2'])
      const c1 = summaries.find((s) => s.characterId === 'c1')
      expect(c1).toEqual({ characterId: 'c1', name: '가', class: 3, race: 4, level: 1 })
    })

    it('요약 level은 dev 상수가 아니라 문서 level을 그대로 반영한다', async () => {
      // level!=1 문서로 toSummary가 doc.level을 변환함을 고정한다(하드코딩 level:1이면 실패).
      await characters.insert(makeCharacter({ _id: 'lv5', name: '고렙', accountId: 'uid-1', level: 5 }))
      const summary = (await adapter.listCharacters('uid-1')).find((s) => s.characterId === 'lv5')
      expect(summary?.level).toBe(5)
    })

    it('캐릭터가 없으면 빈 배열을 반환한다', async () => {
      const summaries = await adapter.listCharacters('uid-empty')
      expect(summaries).toEqual([])
    })
  })

  describe('assertOwnership', () => {
    it('소유한 캐릭터는 resolve한다', async () => {
      await characters.insert(makeCharacter({ _id: 'own', name: '내캐릭', accountId: 'uid-1' }))
      await expect(adapter.assertOwnership('uid-1', 'own')).resolves.toBeUndefined()
    })

    it('타 계정 캐릭터는 OwnershipError를 던진다', async () => {
      await characters.insert(makeCharacter({ _id: 'other-c', name: '남캐릭', accountId: 'other' }))
      await expect(adapter.assertOwnership('uid-1', 'other-c')).rejects.toThrow(OwnershipError)
    })

    it('존재하지 않는 캐릭터는 OwnershipError를 던진다', async () => {
      await expect(adapter.assertOwnership('uid-1', 'nope')).rejects.toThrow(OwnershipError)
    })

    it('소유하지만 무덤(status=deleted)인 캐릭터는 OwnershipError를 던진다 (삭제 후 재진입 차단)', async () => {
      // 다층 guard: accountId는 uid-1로 일치(소유 검사 통과)하고 status='deleted'에서만 실패시켜,
      // 소유 검사가 아니라 신규 status 검사가 거부의 원인임을 고정한다. findById는 findByAccount와
      // 달리 status를 필터하지 않으므로, 이 검사가 없으면 소유자가 자기 삭제 캐릭터 id로 select→
      // command 진입해 재로그인 차단 불변식(Story 8)을 우회한다.
      await characters.insert(
        makeCharacter({
          _id: 'own-dead',
          name: '내무덤',
          accountId: 'uid-1',
          status: 'deleted',
          deletedAt: new Date(),
        }),
      )
      await expect(adapter.assertOwnership('uid-1', 'own-dead')).rejects.toThrow(OwnershipError)
    })
  })

  describe('createCharacter', () => {
    /** 전체 create_ply DTO 팩토리 — 케이스별로 override한다. */
    function makeDto(overrides: Partial<Parameters<typeof adapter.createCharacter>[1]> = {}) {
      return {
        name: '새캐릭',
        gender: 1,
        class: 2,
        race: 5, // HUMAN [+0,+0,+1,+0,+0]
        stats: [10, 10, 10, 10, 10] as [number, number, number, number, number],
        weapon: 2,
        alignment: 1,
        ...overrides,
      }
    }

    it('Character를 삽입하고(accountId·gold=500·종족보정 스탯) CharacterSummary를 반환한다', async () => {
      const summary = await adapter.createCharacter('uid-1', makeDto())

      expect(summary.name).toBe('새캐릭')
      expect(summary.class).toBe(2)
      expect(summary.race).toBe(5)
      expect(summary.level).toBe(1)
      expect(summary.characterId).toMatch(/.+/)

      const persisted = await characters.findById(summary.characterId)
      expect(persisted).not.toBeNull()
      expect(persisted?.accountId).toBe('uid-1')
      expect(persisted?.gold).toBe(500)
      // HUMAN 보정 [+0,+0,+1,+0,+0]: 맷집만 +1.
      expect(persisted?.stats).toEqual([10, 10, 11, 10, 10])
      expect(persisted?.name).toBe('새캐릭')
      expect(persisted?.status).toBe('active')
    })

    it('전투 vitals(level=1·hpCurrent·mpCurrent)를 최대치로 시딩하고 insert parse를 통과한다', async () => {
      // makeDto는 class:2 — level 1 최대치로 hpCurrent/mpCurrent를 시딩한다(만피·만마 출발).
      const summary = await adapter.createCharacter('uid-1', makeDto({ class: 2 }))
      expect(summary.level).toBe(1)

      const persisted = await characters.findById(summary.characterId)
      expect(persisted?.level).toBe(1)
      expect(persisted?.hpCurrent).toBe(seedVitals(2, 1).hpCurrent)
      expect(persisted?.mpCurrent).toBe(seedVitals(2, 1).mpCurrent)
      // 1레벨 신규는 experience 0으로 시딩하고 최신 스키마 버전(8)으로 스탬프한다.
      // 생성 경로가 CURRENT_CHARACTER_SCHEMA_VERSION을 공유하므로 load 경로 backfill 목표 버전과
      // 항상 일치한다(버전 드리프트 차단).
      expect(persisted?.experience).toBe(0)
      expect(persisted?.schemaVersion).toBe(8)
      // 신규 문서는 backfillCharacterV5와 동일 시드값(빈 spells·[0,0,0,0] realm)을 갖는다(버전 드리프트 차단).
      expect(persisted?.spells).toEqual(new Array<number>(16).fill(0))
      expect(persisted?.realm).toEqual([0, 0, 0, 0])
    })

    it('insert한 문서에 시작 레벨 기준 dailyUses 시드가 있고 strict parse를 통과한다 (G1 b)', async () => {
      const summary = await adapter.createCharacter('uid-1', makeDto())

      // load 경로 backfill(V7)이 채운 값이 아니라 실제 insert된 raw 문서를 본다.
      const raw = await db
        .collection<{ _id: string } & Record<string, unknown>>('characters')
        .findOne({ _id: summary.characterId })
      expect(raw?.dailyUses).toEqual(seedDailyUses(1))
      // nameKey는 저장 전용이라 공유 스키마에 없다.
      const { nameKey, ...character }: Record<string, unknown> = raw ?? {}
      expect(nameKey).toBe('새캐릭')
      expect(characterSchema.safeParse(character).success).toBe(true)
    })

    it('gender·weapon(선택)을 영속하고 성향 스칼라는 0에서 출발한다', async () => {
      const summary = await adapter.createCharacter(
        'uid-1',
        makeDto({ gender: 2, weapon: 5, alignment: 2 }),
      )
      const persisted = await characters.findById(summary.characterId)
      expect(persisted?.gender).toBe(2)
      expect(persisted?.weapon).toBe(5)
      // 생성 선택은 PCHAOS 동의이고 성향 스칼라가 아니다 — 원본 init_ply처럼 0에서 출발한다(command1.c:217).
      expect(persisted?.alignment).toBe(0)
    })

    // 생성 선악 선택(1=선/2=악)은 PCHAOS 동의 선택이다(command1.c:302-316, 악 F_SET·선 F_CLR).
    it.each([
      { choice: 2, chaos: true, pchaos: true },
      { choice: 1, chaos: false, pchaos: false },
    ])(
      '선악 선택 $choice → 저장 문서 alignment 0·chaos $chaos, PCHAOS 비트 $pchaos',
      async ({ choice, chaos, pchaos }) => {
        const summary = await adapter.createCharacter('uid-1', makeDto({ alignment: choice }))

        // load 경로가 아니라 실제 insert된 raw 문서를 본다 — 선(1)도 chaos 키를 false로 명시해야 한다.
        const raw = await db
          .collection<{ _id: string } & Record<string, unknown>>('characters')
          .findOne({ _id: summary.characterId })
        expect(raw?.alignment).toBe(0)
        expect(raw).toHaveProperty('chaos', chaos)

        const persisted = await characters.findById(summary.characterId)
        expect(persisted).not.toBeNull()
        if (persisted === null) return
        expect(F_ISSET(composeCharacterFlags(persisted, 0), PCHAOS)).toBe(pchaos)
      },
    )

    it('종족 보정을 포인트바이 스탯에 더하되 3~18을 벗어나도 재클램프하지 않는다 (no-clamp 양방향 증거)', async () => {
      // 포인트바이 [18,3,3,18,3](합 45 ≤54, 각 3~18) + HALFGIANT(7) [+2,0,0,-1,-1]
      //   → 저장 [20,3,3,17,2]: 힘 20(>18)·신앙 2(<3) 둘 다 미클램프.
      const summary = await adapter.createCharacter(
        'uid-1',
        makeDto({ race: 7, stats: [18, 3, 3, 18, 3] }),
      )
      const persisted = await characters.findById(summary.characterId)
      expect(persisted?.stats).toEqual([20, 3, 3, 17, 2])
    })
  })

  describe('deleteCharacter', () => {
    it('소유한 캐릭터를 소프트 삭제한다 (findById 보존·status=deleted, findByAccount 제외)', async () => {
      await characters.insert(makeCharacter({ _id: 'del', name: '삭제대상', accountId: 'uid-1' }))

      await adapter.deleteCharacter('uid-1', 'del')

      // 물리 보존 측: 문서는 남되 무덤 상태로 표시된다.
      const persisted = await characters.findById('del')
      expect(persisted?.status).toBe('deleted')
      expect(persisted?.deletedAt).toBeInstanceOf(Date)
      // 논리적으로 없는 측: 목록에서 사라진다(재로그인 차단).
      expect(await adapter.listCharacters('uid-1')).toEqual([])
    })

    it('타 계정 캐릭터 삭제는 OwnershipError를 던지고 소프트 삭제하지 않는다 (내부 이중 assert)', async () => {
      await characters.insert(makeCharacter({ _id: 'other-del', name: '남캐릭', accountId: 'other' }))

      await expect(adapter.deleteCharacter('uid-1', 'other-del')).rejects.toThrow(OwnershipError)

      // 내부 assertOwnership이 막아 softDelete가 실행되지 않는다(여전히 active).
      const persisted = await characters.findById('other-del')
      expect(persisted?.status).toBe('active')
    })

    it('존재하지 않는 캐릭터 삭제는 OwnershipError를 던진다', async () => {
      await expect(adapter.deleteCharacter('uid-1', 'nope')).rejects.toThrow(OwnershipError)
    })
  })
})
