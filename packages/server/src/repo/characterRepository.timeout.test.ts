import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MongoOperationTimeoutError, type Db } from 'mongodb'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createBlockedReplies, measure } from './blockedReplies.testutil.js'
import { CharacterRepository } from './characterRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { ObjectRepository } from './objectRepository.js'

/** 막는 시간과 넉넉히 벌려, 정확한 시각이 아니라 어느 쪽이 먼저인지만 본다. */
const LIMIT_MS = 400
const BLOCK_MS = 1_300
const WRITE_BLOCK_MS = 600

/** 조회 하나는 제한 안에 끝나고 둘의 합은 제한을 넘는다. */
const SHARED_LIMIT_MS = 1_800
const EACH_BLOCK_MS = 1_200

/** 타이머와 `performance.now()`의 차이. 제한 시간을 다 기다렸는지 볼 때 뺀다. */
const CLOCK_SLACK_MS = 50

const SEED = makeCharacter({ _id: 'char-a', name: '나래', class: 3 })
const NEWCOMER = makeCharacter({ _id: 'char-b', name: '가람' })
const ROSTER_ENTRY = { _id: 'char-a', name: '나래', class: 3 }
const PROFILE = { ...ROSTER_ENTRY, race: SEED.race }

type Call = readonly [string, (repo: CharacterRepository) => Promise<unknown>, unknown]

/** 제한을 건 조회 전부와 정상 결과. `insert`가 삽입 앞에 하는 조회는 따로 본다. */
const LOOKUPS: readonly Call[] = [
  ['findById', (repo) => repo.findById('char-a'), SEED],
  ['findByAccount', (repo) => repo.findByAccount(SEED.accountId), [SEED]],
  ['countByAccount', (repo) => repo.countByAccount(SEED.accountId), 1],
  // 키 없는 문서만 맞으므로 `hasLegacyName`까지 가야 참이다.
  ['isNameTaken', (repo) => repo.isNameTaken('kim'), true],
  ['findActiveByName', (repo) => repo.findActiveByName('나래'), { _id: 'char-a', name: '나래' }],
  ['findFingerProfileByName', (repo) => repo.findFingerProfileByName('나래'), PROFILE],
  ['findActiveRosterEntries', (repo) => repo.findActiveRosterEntries(['char-a']), [ROSTER_ENTRY]],
]

/**
 * 제한을 걸지 않은 메서드. `init`과 `ObjectRepository`에 맡기는 `hydrateInventory`는 뺀다. 결과로 DB까지 갔는지도
 * 본다. 갱신과 삭제는 맞는 문서가 없으면 던진다.
 */
const UNLIMITED: readonly Call[] = [
  [
    'listNameOverlaps',
    (repo) => repo.listNameOverlaps(),
    [
      {
        folded: 'kim',
        characters: [
          { _id: 'old-1', name: 'KIM' },
          { _id: 'old-2', name: 'Kim' },
        ],
      },
    ],
  ],
  ['insertIfAbsent', (repo) => repo.insertIfAbsent(NEWCOMER), true],
  ['updateById', (repo) => repo.updateById('char-a', { gold: 7 }), undefined],
  ['softDelete', (repo) => repo.softDelete('char-a'), undefined],
  ['deleteById', (repo) => repo.deleteById('char-a'), undefined],
]

describe('CharacterRepository 조회 제한 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let objects: ObjectRepository
  let limited: CharacterRepository
  /** 제한을 넘기지 않은 저장소. */
  let standard: CharacterRepository
  let replies: ReturnType<typeof createBlockedReplies>

  /** 저장소를 거치지 않고 넣는다 — `nameKey`가 없는 기존 문서를 만든다. */
  const insertRaw = (docs: { _id: string; name: string; class?: number }[]) =>
    db.collection<{ _id: string }>('characters').insertMany(docs)

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_character_timeout_test', { enableTestCommands: true })
    replies = createBlockedReplies(harness)
    db = harness.db
    objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    limited = new CharacterRepository(db, objects, LIMIT_MS)
    standard = new CharacterRepository(db, objects)
    await standard.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('characters').deleteMany({})
    await standard.insert(SEED)
    await insertRaw([
      { _id: 'old-1', name: 'KIM' },
      { _id: 'old-2', name: 'Kim' },
    ])
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await replies.unblockReplies()
  })

  it('응답이 오지 않으면 조회 일곱이 저마다 제한 시간 뒤 오류로 끝나고 연결을 돌려준다', async () => {
    await replies.warmPool(LOOKUPS.length)
    // `countDocuments`는 서버에 `aggregate`로 나간다.
    await replies.blockReplies(['find', 'aggregate'], BLOCK_MS)
    expect(replies.checkedOut).toBe(0)

    const outcomes = await Promise.all(LOOKUPS.map(([, look]) => measure(() => look(limited))))

    const results = outcomes.map(({ error, elapsedMs }, index) => ({
      lookup: LOOKUPS[index]?.[0],
      timedOut: error instanceof MongoOperationTimeoutError,
      afterLimit: elapsedMs >= LIMIT_MS - CLOCK_SLACK_MS,
      beforeReply: elapsedMs < BLOCK_MS,
    }))
    expect(results).toEqual(
      LOOKUPS.map(([lookup]) => ({ lookup, timedOut: true, afterLimit: true, beforeReply: true })),
    )
    expect(replies.peakCheckedOut).toBe(LOOKUPS.length)
    await replies.waitForCheckedOut(0)
  })

  it('isNameTaken의 조회 둘은 제한 하나를 함께 써, 저마다 짧아도 합이 제한을 넘으면 끊긴다', async () => {
    const shared = new CharacterRepository(db, objects, SHARED_LIMIT_MS)
    await replies.warmPool(1)
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await replies.blockReplies(['find'], EACH_BLOCK_MS)
    let sent = 0
    const countSent = () => (sent += 1)
    harness.client.on('connectionCheckedOut', countSent)

    const { error, elapsedMs } = await measure(() => shared.isNameTaken('kim'))
    harness.client.off('connectionCheckedOut', countSent)

    expect(error).toBeInstanceOf(MongoOperationTimeoutError)
    // 첫 조회는 끝났고 끊긴 것은 둘째다.
    expect(sent).toBe(2)
    expect(elapsedMs).toBeLessThan(2 * EACH_BLOCK_MS)
    expect(timeout.mock.calls).toEqual([[SHARED_LIMIT_MS]])
    await replies.waitForCheckedOut(0)
  })

  it('insert는 삽입 앞의 조회가 끊기면 문서를 만들지 않고 연결을 돌려준다', async () => {
    await replies.warmPool(1)
    await replies.blockReplies(['find'], BLOCK_MS)

    const { error, elapsedMs } = await measure(() => limited.insert(NEWCOMER))

    expect(error).toBeInstanceOf(MongoOperationTimeoutError)
    expect(elapsedMs).toBeGreaterThanOrEqual(LIMIT_MS - CLOCK_SLACK_MS)
    expect(elapsedMs).toBeLessThan(BLOCK_MS)
    await replies.waitForCheckedOut(0)

    await replies.unblockReplies()
    expect(await standard.findById(NEWCOMER._id)).toBeNull()
  })

  it('insert의 삽입은 제한보다 오래 걸려도 끊기지 않고 반영된다', async () => {
    await replies.warmPool(1)
    await replies.blockReplies(['insert'], WRITE_BLOCK_MS)

    const { error, elapsedMs } = await measure(() => limited.insert(NEWCOMER))

    expect(error).toBeUndefined()
    expect(elapsedMs).toBeGreaterThanOrEqual(WRITE_BLOCK_MS - CLOCK_SLACK_MS)
    expect(await standard.findById(NEWCOMER._id)).toEqual(NEWCOMER)
  })

  it('나머지 쓰기 넷도 제한보다 오래 걸려도 끊기지 않고 반영된다', async () => {
    await standard.insert(makeCharacter({ _id: 'char-c', name: '다솜' }))
    await standard.insert(makeCharacter({ _id: 'char-d', name: '라온' }))
    await replies.blockReplies(['update', 'delete'], WRITE_BLOCK_MS)

    const outcomes = await Promise.all([
      measure(() => limited.insertIfAbsent(NEWCOMER)),
      measure(() => limited.updateById('char-a', { gold: 7 })),
      measure(() => limited.softDelete('char-c')),
      measure(() => limited.deleteById('char-d')),
    ])

    expect(outcomes.map(({ error }) => error)).toEqual(outcomes.map(() => undefined))
    for (const { elapsedMs } of outcomes) {
      expect(elapsedMs).toBeGreaterThanOrEqual(WRITE_BLOCK_MS - CLOCK_SLACK_MS)
    }
    expect(await standard.findById(NEWCOMER._id)).toEqual(NEWCOMER)
    expect((await standard.findById('char-a'))?.gold).toBe(7)
    expect((await standard.findById('char-c'))?.status).toBe('deleted')
    expect(await standard.findById('char-d')).toBeNull()
  })

  it('명부가 드라이버의 첫 묶음(101건)보다 길어도 한 번의 응답으로 읽는다', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `member-${index}`)
    await insertRaw(ids.map((_id) => ({ _id, name: _id, class: 1 })))
    await replies.blockReplies(['getMore'], BLOCK_MS)

    const { value, elapsedMs } = await measure(() => standard.findActiveRosterEntries(ids))

    expect(value).toHaveLength(ids.length)
    expect(elapsedMs).toBeLessThan(BLOCK_MS)
  })

  it('한 계정의 캐릭터가 드라이버의 첫 묶음(101건)보다 많아도 한 번의 응답으로 읽는다', async () => {
    const accountId = 'acc-many'
    const many = Array.from({ length: 150 }, (_, index) =>
      makeCharacter({ _id: `many-${index}`, name: `many-${index}`, accountId }),
    )
    await insertRaw(many)
    await replies.blockReplies(['getMore'], BLOCK_MS)

    const { value, elapsedMs } = await measure(() => standard.findByAccount(accountId))

    // 정렬하지 않는 조회라 순서는 보지 않는다.
    expect(value).toHaveLength(many.length)
    expect(value).toEqual(expect.arrayContaining(many))
    expect(elapsedMs).toBeLessThan(BLOCK_MS)
  })

  describe('제한 신호', () => {
    it.each(LOOKUPS)(
      '%s는 부를 때마다 30초 신호를 하나씩 새로 만든다',
      async (_name, look, found) => {
        const timeout = vi.spyOn(AbortSignal, 'timeout')

        expect(await look(standard)).toEqual(found)
        expect(timeout.mock.calls).toEqual([[30_000]])

        await look(standard)
        expect(timeout.mock.calls).toEqual([[30_000], [30_000]])
      },
    )

    it('insert는 삽입 앞의 조회에 30초 신호를 하나만 만든다', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      await standard.insert(NEWCOMER)

      expect(timeout.mock.calls).toEqual([[30_000]])
    })

    it.each(UNLIMITED)('%s는 신호를 만들지 않는다', async (_name, call, result) => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      expect(await call(standard)).toEqual(result)

      expect(timeout).not.toHaveBeenCalled()
    })
  })
})
