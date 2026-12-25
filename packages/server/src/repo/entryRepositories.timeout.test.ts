import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MongoOperationTimeoutError, type Db } from 'mongodb'
import type { BankAccount, ObjectInstance, RoomState } from 'shared'
import { makeObjectInstance, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { AccountRepository } from './accountRepository.js'
import { BankRepository } from './bankRepository.js'
import { createBlockedReplies, measure } from './blockedReplies.testutil.js'
import { createMongoTestDb, type MongoTestDb } from './mongoTestDb.testutil.js'
import { ObjectRepository } from './objectRepository.js'
import { READ_TIMEOUT_MS } from './readLimit.js'
import { WorldRepository } from './worldRepository.js'

/**
 * 계정·아이템·은행·방 상태 저장소의 읽기 제한. 넷을 한 파일에서 보아 mongod를 한 번만 띄운다. 캐릭터는
 * `characterRepository.timeout.test.ts`에서 본다.
 */

/** 막는 시간과 넉넉히 벌려, 정확한 시각이 아니라 어느 쪽이 먼저인지만 본다. */
const LIMIT_MS = 400
const READ_BLOCK_MS = 1_300
const WRITE_BLOCK_MS = 600

/** mongod와 Node의 시계 차이. 막은 시간을 다 기다렸는지 볼 때 뺀다. 빼고도 쓰기의 하한은 읽기 제한보다 길다. */
const CLOCK_SLACK_MS = 50

const WRITE_COMMANDS = ['insert', 'update', 'delete', 'findAndModify']

const COLLECTIONS = ['accounts', 'objects', 'bankAccounts', 'roomStates']

const OWNER = { type: 'character', id: 'char-a' } as const

const object = (_id: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance =>
  makeObjectInstance({ _id, owner: OWNER, ...overrides })

const bankAccount = (_id: string, owner: string): BankAccount => ({
  _id,
  owner,
  gold: 100,
  schemaVersion: 1,
})

const roomState = (roomId: number): RoomState => ({
  roomId,
  exits: [],
  respawn: [],
  schemaVersion: 1,
})

/** 네 저장소 한 벌. 제한을 넘기지 않으면 생성자의 기본값을 쓴다. */
const createRepos = (db: Db, limitMs?: number) => {
  const objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() }, limitMs)
  return {
    accounts: new AccountRepository(db, limitMs),
    objects,
    bank: new BankRepository(db, objects, limitMs),
    world: new WorldRepository(db, limitMs),
  }
}

type Repos = ReturnType<typeof createRepos>
type Call = readonly [string, (repos: Repos) => Promise<unknown>, unknown]

/** 네 저장소의 읽기 전부와 정상 결과. `hydrateHoldings`는 `objects.findByOwner`에 맡기므로 뺀다. */
const READS: readonly Call[] = [
  [
    'accounts.findById',
    ({ accounts }) => accounts.findById('acc-a'),
    expect.objectContaining({ _id: 'acc-a', role: 'player' }),
  ],
  ['objects.findById', ({ objects }) => objects.findById('obj-a'), object('obj-a')],
  ['objects.findByOwner', ({ objects }) => objects.findByOwner(OWNER), [object('obj-a')]],
  ['bank.findById', ({ bank }) => bank.findById('bank-a'), bankAccount('bank-a', 'char-a')],
  ['bank.findByOwner', ({ bank }) => bank.findByOwner('char-a'), bankAccount('bank-a', 'char-a')],
  ['world.findByRoomId', ({ world }) => world.findByRoomId(1), roomState(1)],
]

/** 네 저장소의 쓰기 전부와 그 결과. 서로 다른 문서를 바꾼다. */
const WRITES: readonly Call[] = [
  [
    'accounts.upsert',
    ({ accounts }) => accounts.upsert({ _id: 'acc-new' }),
    expect.objectContaining({ _id: 'acc-new', role: 'player' }),
  ],
  ['accounts.updateRole', ({ accounts }) => accounts.updateRole('acc-a', 'builder'), undefined],
  ['accounts.setStatus', ({ accounts }) => accounts.setStatus('acc-b', 'banned'), undefined],
  ['objects.insert', ({ objects }) => objects.insert(object('obj-new')), undefined],
  ['objects.updateById', ({ objects }) => objects.updateById('obj-a', { value: 7 }), undefined],
  ['objects.upsert', ({ objects }) => objects.upsert(object('obj-put')), undefined],
  ['objects.deleteById', ({ objects }) => objects.deleteById('obj-b'), undefined],
  ['objects.deleteIfExists', ({ objects }) => objects.deleteIfExists('obj-c'), undefined],
  [
    'bank.ensureForOwner',
    ({ bank }) => bank.ensureForOwner('char-new', 'bank-new'),
    { account: { ...bankAccount('bank-new', 'char-new'), gold: 0 }, created: true },
  ],
  ['bank.insert', ({ bank }) => bank.insert(bankAccount('bank-put', 'char-put')), undefined],
  ['bank.updateById', ({ bank }) => bank.updateById('bank-a', { gold: 7 }), undefined],
  ['bank.deleteById', ({ bank }) => bank.deleteById('bank-b'), undefined],
  ['world.upsert', ({ world }) => world.upsert(roomState(3)), undefined],
  ['world.deleteByRoomId', ({ world }) => world.deleteByRoomId(2), undefined],
]

describe('계정·아이템·은행·방 상태 저장소의 읽기 제한 (integration)', () => {
  let harness: MongoTestDb
  let db: Db
  /** 준비와 확인에 쓴다. 연결을 새로 맺는 시간이 짧은 제한에 들지 않는다. */
  let repos: Repos
  let limited: Repos
  let replies: ReturnType<typeof createBlockedReplies>

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_entry_timeout_test', { enableTestCommands: true })
    replies = createBlockedReplies(harness)
    db = harness.db
    repos = createRepos(db)
    limited = createRepos(db, LIMIT_MS)
    await Promise.all([repos.accounts.init(), repos.objects.init(), repos.bank.init()])
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await Promise.all(COLLECTIONS.map((name) => db.collection(name).deleteMany({})))
    const { accounts, objects, bank, world } = repos
    await Promise.all([
      accounts.upsert({ _id: 'acc-a' }),
      accounts.upsert({ _id: 'acc-b' }),
      objects.insert(object('obj-a')),
      objects.insert(object('obj-b', { owner: { type: 'bank', id: 'bank-a' } })),
      objects.insert(object('obj-c', { owner: { type: 'bank', id: 'bank-a' } })),
      bank.insert(bankAccount('bank-a', 'char-a')),
      bank.insert(bankAccount('bank-b', 'char-b')),
      world.upsert(roomState(1)),
      world.upsert(roomState(2)),
    ])
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await replies.unblockReplies()
  })

  describe('응답이 오지 않을 때', () => {
    it('읽기 여섯이 저마다 제한 시간 뒤 오류로 끝나고 연결을 돌려준다', async () => {
      await replies.warmPool(READS.length)
      await replies.blockReplies(['find'], READ_BLOCK_MS)
      expect(replies.checkedOut).toBe(0)

      const outcomes = await Promise.all(READS.map(([, read]) => measure(() => read(limited))))

      const results = outcomes.map(({ error, elapsedMs }, index) => ({
        read: READS[index]?.[0],
        timedOut: error instanceof MongoOperationTimeoutError,
        afterLimit: elapsedMs >= LIMIT_MS - CLOCK_SLACK_MS,
        beforeReply: elapsedMs < READ_BLOCK_MS,
      }))
      expect(results).toEqual(
        READS.map(([read]) => ({ read, timedOut: true, afterLimit: true, beforeReply: true })),
      )
      expect(replies.peakCheckedOut).toBe(READS.length)
      await replies.waitForCheckedOut(0)
    })

    it('ensureForOwner가 중복 키 뒤에 다시 하는 읽기도 끊기고 연결을 돌려준다', async () => {
      await replies.warmPool(1)
      const timeout = vi.spyOn(AbortSignal, 'timeout')
      await replies.blockReplies(['find'], READ_BLOCK_MS)

      // 다른 캐릭터가 쓰는 계좌 id를 넘겨, 경합 없이 중복 키 오류를 낸다.
      const { error, elapsedMs } = await measure(() =>
        limited.bank.ensureForOwner('char-new', 'bank-a'),
      )

      expect(error).toBeInstanceOf(MongoOperationTimeoutError)
      expect(elapsedMs).toBeGreaterThanOrEqual(LIMIT_MS - CLOCK_SLACK_MS)
      expect(elapsedMs).toBeLessThan(READ_BLOCK_MS)
      expect(timeout.mock.calls).toEqual([[LIMIT_MS]])
      await replies.waitForCheckedOut(0)
    })
  })

  it('소유 아이템이 드라이버의 첫 묶음(101건)보다 많아도 한 번의 응답으로 순서대로 다 읽는다', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `many-${String(index).padStart(3, '0')}`)
    const owner = { type: 'character', id: 'char-many' } as const
    await db
      .collection<{ _id: string }>('objects')
      .insertMany(ids.map((_id) => object(_id, { owner })).reverse())
    await replies.blockReplies(['getMore'], READ_BLOCK_MS)

    const { value, elapsedMs } = await measure(() => limited.objects.findByOwner(owner))

    expect(value).toEqual(ids.map((_id) => object(_id, { owner })))
    expect(elapsedMs).toBeLessThan(READ_BLOCK_MS)
  })

  describe('쓰기', () => {
    it('읽기 제한보다 오래 걸려도 끊기지 않고 반영된다', async () => {
      await replies.blockReplies(WRITE_COMMANDS, WRITE_BLOCK_MS)

      const outcomes = await Promise.all(WRITES.map(([, write]) => measure(() => write(limited))))

      const results = outcomes.map(({ error, value, elapsedMs }, index) => ({
        write: WRITES[index]?.[0],
        error,
        value,
        waited: elapsedMs >= WRITE_BLOCK_MS - CLOCK_SLACK_MS,
      }))
      expect(results).toEqual(
        WRITES.map(([write, , value]) => ({ write, error: undefined, value, waited: true })),
      )

      const { accounts, objects, bank, world } = repos
      expect(await accounts.findById('acc-new')).not.toBeNull()
      expect((await accounts.findById('acc-a'))?.role).toBe('builder')
      expect((await accounts.findById('acc-b'))?.status).toBe('banned')
      const owned = await objects.findByOwner(OWNER)
      expect(owned.map(({ _id, value }) => [_id, value])).toEqual([
        ['obj-a', 7],
        ['obj-new', 50],
        ['obj-put', 50],
      ])
      expect(await objects.findByOwner({ type: 'bank', id: 'bank-a' })).toEqual([])
      expect((await bank.findByOwner('char-new'))?._id).toBe('bank-new')
      expect((await bank.findByOwner('char-put'))?._id).toBe('bank-put')
      expect((await bank.findById('bank-a'))?.gold).toBe(7)
      expect(await bank.findById('bank-b')).toBeNull()
      expect(await world.findByRoomId(3)).toEqual(roomState(3))
      expect(await world.findByRoomId(2)).toBeNull()
    })

    it.each(WRITES)('%s는 신호를 만들지 않는다', async (_name, write, result) => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')

      expect(await write(limited)).toEqual(result)

      expect(timeout).not.toHaveBeenCalled()
    })
  })

  describe('제한 신호', () => {
    it.each(READS)(
      '%s는 부를 때마다 30초 신호를 하나씩 새로 만든다',
      async (_name, read, found) => {
        const timeout = vi.spyOn(AbortSignal, 'timeout')

        expect(READ_TIMEOUT_MS).toBe(30_000)
        expect(await read(repos)).toEqual(found)
        expect(timeout.mock.calls).toEqual([[30_000]])

        await read(repos)
        expect(timeout.mock.calls).toEqual([[30_000], [30_000]])
      },
    )
  })
})
