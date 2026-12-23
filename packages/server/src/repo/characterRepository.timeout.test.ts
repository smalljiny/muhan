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

/** 타이머와 `performance.now()`의 차이. 제한 시간을 다 기다렸는지 볼 때 뺀다. */
const CLOCK_SLACK_MS = 50

const SEED = makeCharacter({ _id: 'char-a', name: '나래', class: 3 })
const NEWCOMER = makeCharacter({ _id: 'char-b', name: '가람' })
const ROSTER_ENTRY = { _id: 'char-a', name: '나래', class: 3 }
const PROFILE = { ...ROSTER_ENTRY, race: SEED.race }

type Call = readonly [string, (repo: CharacterRepository) => Promise<unknown>, unknown]

/** 제한을 건 조회 전부와 정상 결과. */
const LOOKUPS: readonly Call[] = [
  ['findActiveByName', (repo) => repo.findActiveByName('나래'), { _id: 'char-a', name: '나래' }],
  ['findFingerProfileByName', (repo) => repo.findFingerProfileByName('나래'), PROFILE],
  ['findActiveRosterEntries', (repo) => repo.findActiveRosterEntries(['char-a']), [ROSTER_ENTRY]],
]

/**
 * 제한을 걸지 않은 메서드. `init`과 `ObjectRepository`에 맡기는 `hydrateInventory`는 뺀다. 결과로 DB까지 갔는지도
 * 본다. 갱신과 삭제는 맞는 문서가 없으면 던지고, `insert`만 결과로 알 수 없다.
 */
const UNLIMITED: readonly Call[] = [
  ['findById', (repo) => repo.findById('char-a'), SEED],
  ['findByAccount', (repo) => repo.findByAccount(SEED.accountId), [SEED]],
  // 키 없는 문서만 맞으므로 `hasLegacyName`까지 가야 참이다.
  ['isNameTaken', (repo) => repo.isNameTaken('kim'), true],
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
  ['insert', (repo) => repo.insert(NEWCOMER), undefined],
  ['insertIfAbsent', (repo) => repo.insertIfAbsent(NEWCOMER), true],
  ['updateById', (repo) => repo.updateById('char-a', { gold: 7 }), undefined],
  ['softDelete', (repo) => repo.softDelete('char-a'), undefined],
  ['deleteById', (repo) => repo.deleteById('char-a'), undefined],
]

describe('CharacterRepository 조회 제한 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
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
    const objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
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

  it('응답이 오지 않으면 조회 셋이 저마다 제한 시간 뒤 오류로 끝나고 연결을 돌려준다', async () => {
    await replies.warmPool(LOOKUPS.length)
    await replies.blockReplies(['find'], BLOCK_MS)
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

  it('명부가 드라이버의 첫 묶음(101건)보다 길어도 한 번의 응답으로 읽는다', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `member-${index}`)
    await insertRaw(ids.map((_id) => ({ _id, name: _id, class: 1 })))
    await replies.blockReplies(['getMore'], BLOCK_MS)

    const { value, elapsedMs } = await measure(() => standard.findActiveRosterEntries(ids))

    expect(value).toHaveLength(ids.length)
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

    it.each(UNLIMITED)('%s는 신호를 만들지 않는다', async (_name, call, result) => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      expect(await call(standard)).toEqual(result)

      expect(timeout).not.toHaveBeenCalled()
    })
  })
})
