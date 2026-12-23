import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MongoOperationTimeoutError, type Db } from 'mongodb'
import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { FAMILY_READ_TIMEOUT_MS, FamilyRepository } from './familyRepository.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'

const NOW = new Date(Date.UTC(2026, 11, 24, 0, 0, 0))

/**
 * 읽기 제한. 막는 시간과 넉넉히 벌려, 정확한 시각이 아니라 어느 쪽이 먼저인지만 본다. mongod는 막아 둔
 * 명령이 다 끝나야 `failCommand`를 끄므로, 막는 사례마다 막은 시간이 통째로 든다.
 */
const LIMIT_MS = 400
const READ_BLOCK_MS = 1_300
const WRITE_BLOCK_MS = 600

/** mongod와 Node의 시계 차이. 막은 시간을 다 기다렸는지 볼 때 뺀다. 빼고도 쓰기의 하한은 읽기 제한보다 길다. */
const CLOCK_SLACK_MS = 50

const READ_COMMANDS = ['find', 'aggregate']
const WRITE_COMMANDS = ['insert', 'update', 'delete']

const FAMILY = makeFamily()

const MEMBER = { characterId: 'char-a', familyId: 1, status: 'member', since: NOW }

/** 저장소의 읽기 전부. */
const READS: readonly (readonly [string, (repo: FamilyRepository) => Promise<unknown>])[] = [
  ['listFamilies', (repo) => repo.listFamilies()],
  ['getFamily', (repo) => repo.getFamily(1)],
  ['findFamilyByName', (repo) => repo.findFamilyByName('낭인')],
  ['findMembership', (repo) => repo.findMembership('char-a')],
  ['listMembershipsOf', (repo) => repo.listMembershipsOf(1)],
  ['findMembershipsIn', (repo) => repo.findMembershipsIn(1, ['char-a'])],
  ['countMemberships', (repo) => repo.countMemberships(1)],
  ['readNews', (repo) => repo.readNews(1)],
]

type Outcome = { readonly value?: unknown; readonly error?: unknown; readonly elapsedMs: number }

/** 결과나 오류를 걸린 시간과 함께 돌려준다. 거부를 바로 받아 두어 처리되지 않은 거부가 생기지 않는다. */
async function measure(run: () => Promise<unknown>): Promise<Outcome> {
  const startedAt = performance.now()
  try {
    const value = await run()
    return { value, elapsedMs: performance.now() - startedAt }
  } catch (error) {
    return { error, elapsedMs: performance.now() - startedAt }
  }
}

describe('FamilyRepository 읽기 제한 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  let limited: FamilyRepository
  let checkedOut = 0
  /** 동시에 빌린 연결의 최댓값. 이벤트로 적어 두므로 그 순간을 놓치지 않는다. */
  let peakCheckedOut = 0
  let poolCleared = 0

  /** 그 명령들의 응답을 늦춘다. 횟수를 주지 않으면 끌 때까지 모두 늦춘다. */
  const blockReplies = (failCommands: readonly string[], blockTimeMS: number, times?: number) =>
    harness.client.db('admin').command({
      configureFailPoint: 'failCommand',
      mode: times === undefined ? 'alwaysOn' : { times },
      data: { failCommands, blockConnection: true, blockTimeMS },
    })

  const unblockReplies = () =>
    harness.client.db('admin').command({ configureFailPoint: 'failCommand', mode: 'off' })

  /** 빌린 연결이 그 수가 되기를 기다린다. 막은 응답이 풀리기 전에 포기한다. */
  const waitForCheckedOut = (count: number) =>
    vi.waitFor(() => expect(checkedOut).toBe(count), { timeout: 800, interval: 5 })

  /**
   * 쉬는 연결을 그 수만큼 만들어 두고 최댓값을 다시 센다. 연결을 맺는 시간이 읽기 제한에 들지 않게 한다. 느린
   * 환경에서 앞의 ping이 끝난 연결을 뒤의 ping이 다시 쓰면 수가 모자라므로, 동시에 빌릴 때까지 되풀이한다.
   */
  const warmPool = async (count: number) => {
    await blockReplies(['ping'], 50)
    await vi.waitFor(
      async () => {
        peakCheckedOut = 0
        await Promise.all(Array.from({ length: count }, () => db.command({ ping: 1 })))
        expect(peakCheckedOut).toBe(count)
      },
      { timeout: 3_000, interval: 5 },
    )
    peakCheckedOut = 0
  }

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_family_timeout_test', { enableTestCommands: true })
    harness.client.on('connectionCheckedOut', () => {
      checkedOut += 1
      peakCheckedOut = Math.max(peakCheckedOut, checkedOut)
    })
    harness.client.on('connectionCheckedIn', () => (checkedOut -= 1))
    harness.client.on('connectionPoolCleared', () => (poolCleared += 1))
    db = harness.db
    limited = new FamilyRepository(db, LIMIT_MS)
    await limited.init()
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(
      ['families', 'familyMembers', 'familyNews'].map((name) => db.collection(name).deleteMany({})),
    )
    await limited.putFamily(FAMILY)
    await limited.restoreMember('char-a', 1, NOW)
    await limited.appendNews(1, ['첫 줄'], NOW)
    poolCleared = 0
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await unblockReplies()
  })

  describe('응답이 오지 않을 때', () => {
    it('읽기 여덟이 저마다 제한 시간 뒤 오류로 끝나고 연결을 돌려준다', async () => {
      // `countMemberships`만 집계 둘을 함께 보낸다.
      const connections = READS.length + 1
      await warmPool(connections)
      await blockReplies(READ_COMMANDS, READ_BLOCK_MS)
      expect(checkedOut).toBe(0)

      const outcomes = await Promise.all(READS.map(([, read]) => measure(() => read(limited))))

      const results = outcomes.map(({ error, elapsedMs }, index) => ({
        read: READS[index]?.[0],
        timedOut: error instanceof MongoOperationTimeoutError,
        beforeReply: elapsedMs < READ_BLOCK_MS,
      }))
      expect(results).toEqual(READS.map(([read]) => ({ read, timedOut: true, beforeReply: true })))
      expect(peakCheckedOut).toBe(connections)
      await waitForCheckedOut(0)
    })

    it('한 읽기가 끊겨도 같은 클라이언트에서 돌던 다른 읽기는 정상으로 끝난다', async () => {
      await warmPool(2)
      await blockReplies(READ_COMMANDS, READ_BLOCK_MS)
      const other = measure(() => new FamilyRepository(db).getFamily(1))
      const cut = measure(() => limited.findMembership('char-a'))

      expect((await cut).error).toBeInstanceOf(MongoOperationTimeoutError)
      expect(peakCheckedOut).toBe(2)
      // 다른 읽기는 아직 연결을 잡고 응답을 기다린다.
      await waitForCheckedOut(1)

      const { value, elapsedMs } = await other
      expect(value).toEqual(FAMILY)
      expect(elapsedMs).toBeGreaterThanOrEqual(READ_BLOCK_MS - CLOCK_SLACK_MS)
      // 풀이 비워지면 드라이버가 다시 읽어 성공할 수 있으므로 결과만으로는 모른다.
      expect(poolCleared).toBe(0)
      await waitForCheckedOut(0)
    })

    it('끊긴 뒤의 다음 읽기는 정상 결과를 준다', async () => {
      await blockReplies(READ_COMMANDS, READ_BLOCK_MS, 1)
      const { error } = await measure(() => limited.getFamily(1))
      expect(error).toBeInstanceOf(MongoOperationTimeoutError)

      expect(await limited.getFamily(1)).toEqual(FAMILY)
      expect(await limited.findMembership('char-a')).toEqual(MEMBER)
      expect(await limited.countMemberships(1)).toEqual({ members: 1, applicants: 0 })
    })
  })

  it('명부가 드라이버의 첫 묶음(101건)보다 길어도 한 번의 응답으로 읽는다', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `char-${index}`)
    await db
      .collection<{ _id: string }>('familyMembers')
      .insertMany(ids.map((_id) => ({ _id, familyId: 1, status: 'member', since: NOW })))
    await blockReplies(['getMore'], READ_BLOCK_MS)

    const roster = await measure(() => limited.listMembershipsOf(1))
    const found = await measure(() => limited.findMembershipsIn(1, ids))

    expect(roster.value).toHaveLength(ids.length + 1)
    expect(found.value).toHaveLength(ids.length)
    expect(roster.elapsedMs).toBeLessThan(READ_BLOCK_MS)
    expect(found.elapsedMs).toBeLessThan(READ_BLOCK_MS)
  })

  it('쓰기는 읽기 제한보다 오래 걸려도 끊기지 않고 반영된다', async () => {
    await limited.insertApplicant('char-b', 1, NOW)
    await limited.restoreMember('char-c', 1, NOW)
    await limited.appendNews(2, ['지울 줄'], NOW)
    await blockReplies(WRITE_COMMANDS, WRITE_BLOCK_MS)

    const writes = await Promise.all([
      measure(() => limited.insertApplicant('char-d', 1, NOW)),
      measure(() => limited.promoteApplicant('char-b', 1, NOW)),
      measure(() => limited.removeMember('char-c', 1)),
      measure(() => limited.setSubsidy(1, 20, NOW)),
      measure(() => limited.appendNews(1, ['둘째 줄'], NOW)),
      measure(() => limited.putFamily(makeFamily({ id: 3, name: '무영문' }))),
      measure(() => limited.clearNews(2)),
    ])

    expect(writes.map(({ error }) => error)).toEqual(writes.map(() => undefined))
    expect(writes.map(({ value }) => value)).toEqual([
      true,
      true,
      true,
      true,
      true,
      undefined,
      undefined,
    ])
    for (const { elapsedMs } of writes) {
      expect(elapsedMs).toBeGreaterThanOrEqual(WRITE_BLOCK_MS - CLOCK_SLACK_MS)
    }

    expect((await limited.findMembership('char-d'))?.status).toBe('applicant')
    expect((await limited.findMembership('char-b'))?.status).toBe('member')
    expect(await limited.findMembership('char-c')).toBeNull()
    expect((await limited.getFamily(1))?.subsidyUnits).toBe(20)
    expect((await limited.getFamily(3))?.name).toBe('무영문')
    expect(await limited.readNews(1)).toEqual(['첫 줄', '둘째 줄'])
    expect(await limited.readNews(2)).toEqual([])
  })

  describe('제한 신호', () => {
    it('제한을 넘기지 않으면 30초다', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      await new FamilyRepository(db).getFamily(1)

      expect(FAMILY_READ_TIMEOUT_MS).toBe(30_000)
      expect(timeout.mock.calls).toEqual([[30_000]])
    })

    it('쓰기는 신호를 만들지 않는다', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      await limited.insertApplicant('char-b', 1, NOW)
      await limited.promoteApplicant('char-b', 1, NOW)
      await limited.demoteMember('char-b', 1, NOW)
      await limited.cancelApplication('char-b', 1)
      await limited.removeMember('char-a', 1)
      await limited.restoreMember('char-a', 1, NOW)
      await limited.upsertBossMembership('char-a', 1, NOW)
      await limited.appendNews(1, ['둘째 줄'], NOW)
      await limited.clearNews(1)
      await limited.putFamily(FAMILY)
      await limited.setBoss(1, '나래', NOW)
      await limited.setSubsidy(1, 20, NOW)
      await limited.dissolveFamily(1, NOW)

      expect(timeout).not.toHaveBeenCalled()
    })

    it.each(READS)('%s는 부를 때마다 신호를 하나만 새로 만든다', async (_name, read) => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      await read(limited)
      expect(timeout.mock.calls).toEqual([[LIMIT_MS]])

      await read(limited)
      expect(timeout).toHaveBeenCalledTimes(2)
    })
  })
})
