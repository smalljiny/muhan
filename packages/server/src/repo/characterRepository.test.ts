import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { Db, Filter } from 'mongodb'
import { ZodError } from 'zod'
import { neededExp, type Character, type ObjectInstance } from 'shared'
import { CharacterRepository } from './characterRepository.js'
import { CURRENT_CHARACTER_SCHEMA_VERSION, seedDailyUses, seedVitals } from './characterBackfill.js'
import { ObjectRepository } from './objectRepository.js'
import { DocumentNotFoundError } from './types.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'

/** raw v1 문서 직접 주입용 컬렉션 스키마 — 문자열 _id를 강제하고 임의 필드를 허용한다. */
type RawCharacterDoc = { _id: string } & Record<string, unknown>

/** 테스트용 유효 Character 팩토리 — 스키마 shape를 정확히 만족한다. */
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
    // CURRENT 버전으로 시딩해 findById roundtrip이 backfill passthrough가 되게 한다.
    schemaVersion: CURRENT_CHARACTER_SCHEMA_VERSION,
    // 계정 링크 FK(Story 1로 필수화)와 soft-delete 상태 기본값.
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    // v7 완치 일일 카운터 시드 — Character required 필드 충족.
    dailyUses: seedDailyUses(1),
    ...overrides,
  }
}

/** V8 직전 구버전 — 픽스처 버전 grep 가드(리터럴 7 금지)와 구분되는 마이그레이션 입력 버전이다. */
const PRE_V8_SCHEMA_VERSION = 7

/** v7 raw 문서 — alignment는 생성 선택 코드(2), chaos 키 없음. V8 마이그레이션 입력. */
function rawV7Doc(id: string): RawCharacterDoc {
  return {
    _id: id,
    name: `칠세대-${id}`,
    class: 4,
    race: 1,
    stats: [11, 12, 13, 14, 15],
    gold: 700,
    currentRoom: 2,
    hpCurrent: 80,
    mpCurrent: 60,
    level: 30,
    experience: 123456,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    alignment: 2,
    dailyUses: { fullHeal: { cur: 3, lastReset: 1_765_000_000 } },
    schemaVersion: PRE_V8_SCHEMA_VERSION,
    accountId: 'acc-v7',
    status: 'active',
  }
}

/** 테스트용 유효 ObjectInstance 팩토리. */
function makeObject(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ type: 3, ...overrides })
}

describe('CharacterRepository (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let objects: ObjectRepository
  let repo: CharacterRepository

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_repo_test')
    db = harness.db
    // unique 인덱스는 mongod 수명 동안 1회만 만들면 된다(deleteMany는 인덱스를 지우지 않는다).
    objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    repo = new CharacterRepository(db, objects)
    await objects.init()
    await repo.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('characters').deleteMany({})
    await db.collection('objects').deleteMany({})
  })

  it('insert 후 findById로 동일한 Character를 되돌려준다(roundtrip)', async () => {
    const doc = makeCharacter()
    await repo.insert(doc)

    const found = await repo.findById(doc._id)
    expect(found).toEqual(doc)
  })

  it('존재하지 않는 id에 대해 findById는 null을 반환한다', async () => {
    const found = await repo.findById('does-not-exist')
    expect(found).toBeNull()
  })

  it('updateById는 저장된 문서를 갱신한다', async () => {
    const doc = makeCharacter()
    await repo.insert(doc)

    await repo.updateById(doc._id, { gold: 250, currentRoom: 5 })

    const found = await repo.findById(doc._id)
    expect(found?.gold).toBe(250)
    expect(found?.currentRoom).toBe(5)
  })

  it('updateById는 유효하지 않은 부분 패치(gold 음수)를 경계 검증으로 거부한다', async () => {
    const doc = makeCharacter()
    await repo.insert(doc)

    await expect(repo.updateById(doc._id, { gold: -1 })).rejects.toThrow()
  })

  it('updateById는 status를 담지 않은 패치가 status default를 재주입하지 않는다 (무덤 부활 방지)', async () => {
    // 무덤(status='deleted') 문서에 status를 뺀 부분 패치를 적용한다. characterSchema.status에
    // 걸린 .default('active')가 patch 검증에서 다시 동작하면 $set에 status:'active'가 섞여 무덤이
    // 부활한다(silent lost-write). removeDefault 파생 패치 스키마가 이를 막는지 고정한다.
    const doc = makeCharacter({ status: 'deleted', deletedAt: new Date() })
    await repo.insert(doc)

    await repo.updateById(doc._id, { gold: 999 })

    const found = await repo.findById(doc._id)
    expect(found?.gold).toBe(999)
    // 핵심 단언: status가 건드려지지 않아 여전히 'deleted'다(수정 전이면 'active'로 부활).
    expect(found?.status).toBe('deleted')
    expect(found?.deletedAt).toBeInstanceOf(Date)
  })

  it('deleteById는 문서를 제거한다', async () => {
    const doc = makeCharacter()
    await repo.insert(doc)

    await repo.deleteById(doc._id)

    const found = await repo.findById(doc._id)
    expect(found).toBeNull()
  })

  it('잘못된 문서(name 빈 문자열)는 경계 검증으로 거부한다', async () => {
    const invalid = makeCharacter({ name: '' })
    await expect(repo.insert(invalid)).rejects.toThrow()
  })

  it('hydrateInventory는 캐릭터가 소유한 아이템만 반환한다', async () => {
    const char = makeCharacter({ _id: 'char-A' })
    await repo.insert(char)

    const owned1 = makeObject({ _id: 'o1', owner: { type: 'character', id: 'char-A' } })
    const owned2 = makeObject({ _id: 'o2', owner: { type: 'character', id: 'char-A' } })
    const other = makeObject({ _id: 'o3', owner: { type: 'character', id: 'char-B' } })
    const banked = makeObject({ _id: 'o4', owner: { type: 'bank', id: 'char-A' } })
    await objects.insert(owned1)
    await objects.insert(owned2)
    await objects.insert(other)
    await objects.insert(banked)

    const inventory = await repo.hydrateInventory('char-A')
    expect(inventory.map((o) => o._id).sort()).toEqual(['o1', 'o2'])
  })

  it('캐릭터 문서에는 권한 인벤토리 배열이 저장되지 않는다', async () => {
    const doc = makeCharacter()
    await repo.insert(doc)

    const raw = await db.collection<Character>('characters').findOne({ _id: doc._id } as Filter<Character>)
    expect(raw).not.toBeNull()
    expect(raw).not.toHaveProperty('inventory')
    expect(raw).not.toHaveProperty('items')
  })

  it('name unique 인덱스: 같은 name의 두 번째 캐릭터 insert는 거부된다', async () => {
    // _id는 다르게, name만 동일하게 — 실패가 name 인덱스에서 나야 한다(_id 충돌 아님).
    await repo.insert(makeCharacter({ _id: 'char-x', name: '중복이름' }))
    await expect(repo.insert(makeCharacter({ _id: 'char-y', name: '중복이름' }))).rejects.toThrow()
  })

  it('accountId는 insert→findById 왕복에서 보존된다', async () => {
    const doc = makeCharacter({ _id: 'char-acc', accountId: 'acc-42' })
    await repo.insert(doc)

    const found = await repo.findById(doc._id)
    expect(found?.accountId).toBe('acc-42')
  })

  it('findByAccount는 해당 계정의 삭제되지 않은 캐릭터만 반환한다', async () => {
    await repo.insert(makeCharacter({ _id: 'c1', name: '가', accountId: 'acc-1' }))
    await repo.insert(makeCharacter({ _id: 'c2', name: '나', accountId: 'acc-1' }))
    await repo.insert(makeCharacter({ _id: 'c3', name: '다', accountId: 'acc-2' }))

    const result = await repo.findByAccount('acc-1')
    expect(result.map((c) => c._id).sort()).toEqual(['c1', 'c2'])
  })

  it("findByAccount는 status='deleted' 캐릭터(무덤)를 제외한다", async () => {
    await repo.insert(makeCharacter({ _id: 'live', name: '살아있음', accountId: 'acc-9' }))
    await repo.insert(
      makeCharacter({
        _id: 'dead',
        name: '무덤',
        accountId: 'acc-9',
        status: 'deleted',
        deletedAt: new Date(),
      }),
    )

    const result = await repo.findByAccount('acc-9')
    expect(result.map((c) => c._id)).toEqual(['live'])
  })

  it('findByAccount는 캐릭터가 없는 계정에 대해 빈 배열을 반환한다', async () => {
    const result = await repo.findByAccount('acc-empty')
    expect(result).toEqual([])
  })

  it('countByAccount는 그 계정의 삭제되지 않은 캐릭터만 센다', async () => {
    await repo.insert(makeCharacter({ _id: 'c1', name: '가', accountId: 'acc-1' }))
    await repo.insert(makeCharacter({ _id: 'c2', name: '나', accountId: 'acc-1' }))
    await repo.insert(makeCharacter({ _id: 'c3', name: '다', accountId: 'acc-2' }))
    await repo.softDelete('c2')

    expect(await repo.countByAccount('acc-1')).toBe(1)
    expect(await repo.countByAccount('acc-empty')).toBe(0)
  })

  it('init()은 name unique 인덱스와 accountId 인덱스를 모두 보장한다', async () => {
    const indexes = await db.collection('characters').indexes()
    const keys = indexes.map((idx) => JSON.stringify(idx.key))
    expect(keys).toContain(JSON.stringify({ name: 1 }))
    expect(keys).toContain(JSON.stringify({ accountId: 1 }))
    const nameIndex = indexes.find((idx) => JSON.stringify(idx.key) === JSON.stringify({ name: 1 }))
    expect(nameIndex?.unique).toBe(true)
  })

  it('존재하지 않는 id updateById는 DocumentNotFoundError를 던진다', async () => {
    await expect(repo.updateById('missing', { gold: 10 })).rejects.toThrow(DocumentNotFoundError)
  })

  it('softDelete는 문서를 물리 보존하되 status=deleted+deletedAt로 표시하고 findByAccount에서 제외한다 (양방향 무덤)', async () => {
    const doc = makeCharacter({ _id: 'sd1', name: '자살자', accountId: 'acc-sd' })
    await repo.insert(doc)

    await repo.softDelete(doc._id)

    // 물리 존재 측: findById는 여전히 문서를 돌려주되 status=deleted + deletedAt 세팅(하드 삭제와 구별).
    const found = await repo.findById(doc._id)
    expect(found).not.toBeNull()
    expect(found?.status).toBe('deleted')
    expect(found?.deletedAt).toBeInstanceOf(Date)
    // 논리적으로 없는 측: findByAccount는 무덤 캐릭터를 제외한다(재로그인 차단 불변식).
    const list = await repo.findByAccount('acc-sd')
    expect(list.map((c) => c._id)).not.toContain('sd1')
  })

  it('존재하지 않는 id softDelete는 DocumentNotFoundError를 던진다', async () => {
    await expect(repo.softDelete('missing')).rejects.toThrow(DocumentNotFoundError)
  })

  it('존재하지 않는 id deleteById는 DocumentNotFoundError를 던진다', async () => {
    await expect(repo.deleteById('missing')).rejects.toThrow(DocumentNotFoundError)
  })

  it('findById는 vitals·experience·spells·alignment 없는 v1 문서를 backfill 체인(V8∘V7∘V6∘V5∘V4∘V3∘V2)으로 올려 parse 통과시킨다', async () => {
    // repo.insert는 최신 스키마로 거부하므로 untyped 컬렉션에 raw v1 문서를 직접 주입한다.
    await db.collection<RawCharacterDoc>('characters').insertOne({
      _id: 'v1-load',
      name: '옛전사',
      class: 3,
      race: 2,
      stats: [10, 10, 10, 10, 10],
      gold: 100,
      currentRoom: 1,
      schemaVersion: 1,
      accountId: 'acc-v1',
      status: 'active',
    })

    const found = await repo.findById('v1-load')
    expect(found).not.toBeNull()
    expect(found?.level).toBe(1)
    expect(found?.hpCurrent).toBe(seedVitals(3, 1).hpCurrent)
    expect(found?.mpCurrent).toBe(seedVitals(3, 1).mpCurrent)
    // V3 스텝: level=1이라 experience 0으로 시딩. V5 스텝: 빈 spell store 시딩.
    // V6 스텝: alignment 중립 sentinel 0 시딩. V7 스텝: dailyUses 시딩. V8 스텝: alignment 0 + 최신 버전(8)으로 스탬프.
    expect(found?.experience).toBe(0)
    expect(found?.spells).toEqual(new Array<number>(16).fill(0))
    expect(found?.realm).toEqual([0, 0, 0, 0])
    expect(found?.alignment).toBe(0)
    expect(found?.dailyUses).toEqual(seedDailyUses(1))
    expect(found?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
  })

  it('findByAccount도 v1 문서를 backfill로 올려 반환한다 (parse 이전에 올림)', async () => {
    await db.collection<RawCharacterDoc>('characters').insertOne({
      _id: 'v1-acc',
      name: '옛사제',
      class: 4,
      race: 1,
      stats: [10, 10, 10, 10, 10],
      gold: 100,
      currentRoom: 1,
      schemaVersion: 1,
      accountId: 'acc-v1b',
      status: 'active',
    })

    const list = await repo.findByAccount('acc-v1b')
    expect(list).toHaveLength(1)
    expect(list[0]?.hpCurrent).toBe(seedVitals(4, 1).hpCurrent)
    expect(list[0]?.level).toBe(1)
    expect(list[0]?.experience).toBe(0)
    expect(list[0]?.alignment).toBe(0)
    expect(list[0]?.dailyUses).toEqual(seedDailyUses(1))
    expect(list[0]?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
  })

  it('★판별: level=50 v2 문서를 load하면 level·vitals를 보존하고 experience를 level에 맞게 시딩한다', async () => {
    // 실데이터는 전부 level 1이라 level>1 문서라야 마이그레이션 클로버(level=1 리셋·vitals 재시딩)가
    // 드러난다. V2 가드/스탬프가 CURRENT(3)에 매이면 이 v2 문서가 V2로 흘러 level=1로 클로버된다.
    await db.collection<RawCharacterDoc>('characters').insertOne({
      _id: 'v2-lv50',
      name: '고렙전사',
      class: 3,
      race: 2,
      stats: [10, 10, 10, 10, 10],
      gold: 100,
      currentRoom: 1,
      hpCurrent: 777,
      mpCurrent: 333,
      level: 50,
      schemaVersion: 2,
      accountId: 'acc-v2',
      status: 'active',
    })

    const found = await repo.findById('v2-lv50')
    expect(found?.level).toBe(50) // 보존 — 1로 클로버 금지
    expect(found?.hpCurrent).toBe(777) // vitals 재시딩 금지
    expect(found?.mpCurrent).toBe(333)
    expect(found?.experience).toBe(neededExp(49)) // level L 도달 최소 누적 = neededExp(L-1)
    expect(found?.dailyUses).toEqual(seedDailyUses(50)) // 보존된 level 기준 최대치로 시딩
    expect(found?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
  })

  it('v3 문서를 load하면 V4·V5·V6·V7·V8이 schemaVersion=8로 스탬프하되 기존 필드는 보존한다 (statusEffects 미시딩)', async () => {
    // statusEffects·buffs는 선택 필드라 미시딩. V4는 버전만 3→4, V5는 spells·realm 시딩 + 4→5,
    // V6는 alignment 0 시딩 + 5→6, V7은 dailyUses 시딩 + 6→7, V8은 alignment 0 + 7→8. vitals·level·experience는 불변.
    await db.collection<RawCharacterDoc>('characters').insertOne({
      _id: 'v3-load',
      name: '삼세대',
      class: 3,
      race: 2,
      stats: [10, 10, 10, 10, 10],
      gold: 100,
      currentRoom: 1,
      hpCurrent: 60,
      mpCurrent: 45,
      level: 12,
      experience: 34567,
      schemaVersion: 3,
      accountId: 'acc-v3',
      status: 'active',
    })

    const found = await repo.findById('v3-load')
    expect(found?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
    expect(found?.dailyUses).toEqual(seedDailyUses(12))
    expect(found?.alignment).toBe(0)
    expect(found?.level).toBe(12)
    expect(found?.hpCurrent).toBe(60)
    expect(found?.experience).toBe(34567)
    expect(found?.statusEffects).toBeUndefined()
    expect(found?.buffs).toBeUndefined()
    expect(found?.spells).toEqual(new Array<number>(16).fill(0))
  })

  it('v5 문서를 load하면 V7이 dailyUses를 시딩하고 V8이 생성 선택 코드 alignment를 0으로 되돌린다', async () => {
    // V6는 기존 alignment(2)를 보존하지만 그 값은 성향 스칼라가 아니라 생성 선택 코드라 V8이 0으로
    // 되돌린다(스펙 §3.1, D3). 통합 레벨에서 체인 결과를 고정한다.
    await db.collection<RawCharacterDoc>('characters').insertOne({
      _id: 'v5-load',
      name: '오세대',
      class: 4,
      race: 1,
      stats: [11, 12, 13, 14, 15],
      gold: 700,
      currentRoom: 2,
      hpCurrent: 80,
      mpCurrent: 60,
      level: 20,
      experience: 123456,
      spells: new Array<number>(16).fill(0),
      realm: [0, 0, 0, 0],
      alignment: 2,
      schemaVersion: 5,
      accountId: 'acc-v5',
      status: 'active',
    })

    const found = await repo.findById('v5-load')
    expect(found?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
    expect(found?.dailyUses).toEqual(seedDailyUses(20))
    expect(found?.alignment).toBe(0) // V8이 선택 코드 2를 0으로 되돌린다
    expect(found?.level).toBe(20)
    expect(found?.experience).toBe(123456)
  })

  it('findById는 dailyUses 없는 v6 문서를 V7로 올려 level 기준 dailyUses를 시딩한다 (G1 a)', async () => {
    await db.collection<RawCharacterDoc>('characters').insertOne({
      _id: 'v6-load',
      name: '육세대',
      class: 4,
      race: 1,
      stats: [11, 12, 13, 14, 15],
      gold: 700,
      currentRoom: 2,
      hpCurrent: 80,
      mpCurrent: 60,
      level: 100,
      experience: 123456,
      spells: new Array<number>(16).fill(0),
      realm: [0, 0, 0, 0],
      alignment: 1,
      schemaVersion: 6,
      accountId: 'acc-v6',
      status: 'active',
    })

    const found = await repo.findById('v6-load')
    expect(found?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
    expect(found?.dailyUses).toEqual({ fullHeal: { cur: 16, lastReset: 0 } })
    expect(found?.alignment).toBe(0) // V8이 선택 코드 1을 0으로 되돌린다
    expect(found?.level).toBe(100)
  })

  it('findByAccount도 v6 문서를 V7로 올려 dailyUses를 시딩한다 (G1 a)', async () => {
    await db.collection<RawCharacterDoc>('characters').insertOne({
      _id: 'v6-acc',
      name: '육세대사제',
      class: 4,
      race: 1,
      stats: [11, 12, 13, 14, 15],
      gold: 700,
      currentRoom: 2,
      hpCurrent: 80,
      mpCurrent: 60,
      level: 1,
      experience: 0,
      spells: new Array<number>(16).fill(0),
      realm: [0, 0, 0, 0],
      alignment: 2,
      schemaVersion: 6,
      accountId: 'acc-v6b',
      status: 'active',
    })

    const list = await repo.findByAccount('acc-v6b')
    expect(list).toHaveLength(1)
    expect(list[0]?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
    expect(list[0]?.dailyUses).toEqual(seedDailyUses(1))
  })

  it('v7 raw 문서(alignment 2, chaos 없음)를 findById하면 alignment 0·schemaVersion 8이고 chaos는 부재다', async () => {
    await db.collection<RawCharacterDoc>('characters').insertOne(rawV7Doc('v7-load'))

    const found = await repo.findById('v7-load')
    expect(found?.alignment).toBe(0)
    expect(found?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
    expect(found !== null && 'chaos' in found).toBe(false)
    // 다른 필드는 그대로 남는다.
    expect(found?.level).toBe(30)
    expect(found?.dailyUses).toEqual({ fullHeal: { cur: 3, lastReset: 1_765_000_000 } })
  })

  it('v7 문서를 load한 값을 flush 경로(updateById)로 다시 쓰면 저장 문서가 schemaVersion 8·alignment 0이 된다', async () => {
    await db.collection<RawCharacterDoc>('characters').insertOne(rawV7Doc('v7-flush'))

    const found = await repo.findById('v7-flush')
    expect(found).not.toBeNull()
    if (found === null) return
    // saveEngine 어댑터처럼 _id를 떼고 status를 뺀 전체 스냅샷을 patch로 넘긴다.
    const { _id: _ignoredId, status: _ignoredStatus, ...patch } = found
    await repo.updateById('v7-flush', patch)

    const raw = await db.collection<RawCharacterDoc>('characters').findOne({ _id: 'v7-flush' })
    expect(raw?.schemaVersion).toBe(CURRENT_CHARACTER_SCHEMA_VERSION)
    expect(raw?.alignment).toBe(0)
    expect(raw !== null && 'chaos' in raw).toBe(false)
  })

  describe('insertIfAbsent (멱등 시딩)', () => {
    it('빈 컬렉션이면 문서를 삽입하고 true를 반환한다', async () => {
      const doc = makeCharacter({ _id: 'seed-1', name: '시드' })

      const inserted = await repo.insertIfAbsent(doc)

      expect(inserted).toBe(true)
      expect(await repo.findById(doc._id)).toEqual(doc)
    })

    it('같은 _id 문서가 이미 있으면 false를 반환하고 기존 문서를 바꾸지 않는다', async () => {
      const existing = makeCharacter({ _id: 'seed-2', name: '기존', level: 7, gold: 999 })
      await repo.insert(existing)

      const inserted = await repo.insertIfAbsent(
        makeCharacter({ _id: 'seed-2', name: '새시드', level: 1, gold: 100 }),
      )

      expect(inserted).toBe(false)
      const raw = await db.collection<RawCharacterDoc>('characters').findOne({ _id: 'seed-2' })
      expect(raw).toEqual({ ...existing, nameKey: '기존' })
    })

    it('다른 _id가 같은 name을 가지면 E11000(code 11000)으로 reject하고 새 문서를 만들지 않는다', async () => {
      await repo.insert(makeCharacter({ _id: 'owner-of-name', name: '충돌이름' }))

      await expect(
        repo.insertIfAbsent(makeCharacter({ _id: 'seed-3', name: '충돌이름' })),
      ).rejects.toMatchObject({ code: 11000 })

      const raw = await db.collection<RawCharacterDoc>('characters').findOne({ _id: 'seed-3' })
      expect(raw).toBeNull()
    })

    it('스키마 위반 문서(stats 4원소)는 ZodError로 reject하고 컬렉션에 쓰지 않는다', async () => {
      const invalid = makeCharacter({ _id: 'seed-4' })
      const broken = { ...invalid, stats: [10, 10, 10, 10] } as unknown as Character

      await expect(repo.insertIfAbsent(broken)).rejects.toBeInstanceOf(ZodError)

      expect(await db.collection('characters').countDocuments({})).toBe(0)
    })
  })
})
