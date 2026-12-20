import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import type { Db } from 'mongodb'
import type { BankAccount, Character } from 'shared'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import { CharacterRepository } from '../repo/characterRepository.js'
import { BankRepository } from '../repo/bankRepository.js'
import { WorldRepository } from '../repo/worldRepository.js'
import { ObjectRepository } from '../repo/objectRepository.js'
import { makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { NOOP_LOGGER } from '../save/logger.js'
import { SaveEngine } from '../save/saveEngine.js'
import { FakeClock } from '../util/clock.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { createLiveCharacterEntry } from '../world/liveCharacterEntry.js'
import {
  createMarkCharacterDirty,
  createRebaseCharacterSnapshotGold,
  type MarkCharacterDirty,
} from '../world/markCharacterDirty.js'
import { BankTransactionService, InsufficientFundsError } from './bankTransactionService.js'
import { BankGoldCoordinator } from './bankGoldCoordinator.js'

/**
 * BankGoldCoordinator 통합 — 실제 MongoDB 단일노드 replica set·실제 저장소·SaveEngine·
 * BankTransactionService·진입 코어로 "stale flush가 커밋 결과를 되돌리지 못하고 금화 합이 보존됨"을
 * 증명한다(bank-write-behind-coordination 스펙 §3.3·§3.4·§3.7 통합 I1~I7).
 *
 * 저장 엔진은 FakeClock(tick으로 flush 발사)과 즉시 sleep으로 결정적으로 돌린다. in-flight 지연이
 * 필요한 케이스는 캐릭터 저장소 `updateById`를 gate로 붙잡는 래퍼를 엔진에 넘긴다.
 */

/** 즉시 resolve하는 backoff sleep(비결정적 타이밍 제거). */
const immediate = (): Promise<void> => Promise.resolve()

/** 백그라운드 워커가 진행하도록 남은 microtask/macrotask를 비운다. */
const barrier = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** 외부에서 resolve하는 Promise. */
interface Deferred {
  readonly promise: Promise<void>
  readonly resolve: () => void
}

/** 이 테스트가 만든 Deferred — 단언 실패 뒤 afterEach가 열어 shutdown이 gate에 걸려 멈추지 않게 한다. */
const openDeferreds: Deferred[] = []

function deferred(): Deferred {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  const created = { promise, resolve }
  openDeferreds.push(created)
  return created
}

/** Promise의 정착 여부를 관측한다(해제 전 미해결 단언용). */
function track<T>(promise: Promise<T>): { readonly settled: () => boolean } {
  let settled = false
  promise.then(
    () => {
      settled = true
    },
    () => {
      settled = true
    },
  )
  return { settled: () => settled }
}

const CHAR_ID = 'char-1'
const BANK_ID = 'bank-1'

type Supplier = () => number
type TxFn = (
  characterId: string,
  bankAccountId: string,
  amount: number,
  supply: Supplier,
) => Promise<void>

function makeBank(overrides: Partial<BankAccount> = {}): BankAccount {
  return {
    _id: BANK_ID,
    owner: CHAR_ID,
    gold: 1000,
    schemaVersion: 1,
    ...overrides,
  }
}

describe('BankGoldCoordinator (integration, real replset)', () => {
  let harness: MongoTestDb
  let db: Db
  let charRepo: CharacterRepository
  let bankRepo: BankRepository
  let worldRepo: WorldRepository
  let objectRepo: ObjectRepository
  let service: BankTransactionService

  let clock: FakeClock
  let engine: SaveEngine
  let engineDisposed: boolean
  let registry: LiveCharacterRegistry
  /** 테스트(세션·health-pulse 모사)가 직접 쓰는 캐릭터 마킹 — 실제 엔진 markDirty 위임. */
  let markCharacterDirty: MarkCharacterDirty
  /** 다음 캐릭터 updateById 1건을 붙잡는 gate(없으면 그대로 위임). */
  let nextCharWriteGate: { readonly entered: Deferred; readonly release: Deferred } | undefined
  /** 엔진이 캐릭터 저장소 updateById에 진입한 횟수(gate 대기 포함) — fence 중 checkout 건너뛰기 관측용. */
  let charWrites: number

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_bank_coord_test')
    db = harness.db
    const objects = new ObjectRepository(db, makeTemplateIndex([]), { warn: vi.fn() })
    objectRepo = objects
    charRepo = new CharacterRepository(db, objects)
    bankRepo = new BankRepository(db, objects)
    worldRepo = new WorldRepository(db)
    await objects.init()
    await charRepo.init()
    await bankRepo.init()
    service = new BankTransactionService(harness.client, db)
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  beforeEach(async () => {
    await db.collection('characters').deleteMany({})
    await db.collection('bankAccounts').deleteMany({})
    await db.collection('objects').deleteMany({})
    clock = new FakeClock()
    nextCharWriteGate = undefined
    charWrites = 0
    // 캐릭터 write만 세고 gate로 붙잡을 수 있게 감싼다 — 나머지 메서드는 프로토타입으로 charRepo에 위임한다.
    const gatedCharRepo = Object.create(charRepo) as CharacterRepository
    gatedCharRepo.updateById = async (id, patch) => {
      charWrites++
      const gate = nextCharWriteGate
      if (gate !== undefined) {
        nextCharWriteGate = undefined
        gate.entered.resolve()
        await gate.release.promise
      }
      await charRepo.updateById(id, patch)
    }
    engine = new SaveEngine(gatedCharRepo, bankRepo, worldRepo, objectRepo, NOOP_LOGGER, {
      clock,
      queueOptions: { sleep: immediate },
    })
    engine.start()
    engineDisposed = false
    registry = createLiveCharacterRegistry()
    markCharacterDirty = createMarkCharacterDirty((collection, id, snapshot) => {
      engine.markDirty(collection, id, snapshot)
    })
  })

  afterEach(async () => {
    for (const pending of openDeferreds.splice(0)) pending.resolve()
    if (!engineDisposed) await engine.shutdown()
  })

  /** 조정기 조립 — 트랜잭션 서비스는 기본이 실제 서비스, 케이스별 데코레이터로 바꿀 수 있다. */
  function makeCoordinator(
    transactions: Pick<BankTransactionService, 'deposit' | 'withdraw'> = service,
  ): BankGoldCoordinator {
    const raw = (collection: string, id: string, snapshot: unknown): void => {
      engine.markDirty(collection, id, snapshot)
    }
    return new BankGoldCoordinator({
      liveRegistry: registry,
      fence: { openFence: (keys) => engine.openFence(keys) },
      peekPendingCharacter: (id) => engine.peekPending('characters', id),
      markCharacterDirty: createMarkCharacterDirty(raw),
      rebaseCharacterSnapshotGold: createRebaseCharacterSnapshotGold(raw, NOOP_LOGGER),
      transactions,
    })
  }

  /** 트랜잭션 진입을 gate로 붙잡는 데코레이터 — 진입 신호를 낸 뒤 해제까지 실제 서비스를 부르지 않는다. */
  function gatedTransactions(): {
    readonly transactions: Pick<BankTransactionService, 'deposit' | 'withdraw'>
    readonly entered: Deferred
    readonly release: Deferred
  } {
    const entered = deferred()
    const release = deferred()
    const wrap =
      (fn: TxFn): TxFn =>
      async (characterId, bankAccountId, amount, supply) => {
        entered.resolve()
        await release.promise
        await fn(characterId, bankAccountId, amount, supply)
      }
    return {
      transactions: {
        deposit: wrap((...args) => service.deposit(...args)),
        withdraw: wrap((...args) => service.withdraw(...args)),
      },
      entered,
      release,
    }
  }

  /** 트랜잭션 진입 횟수를 세는 데코레이터 — in-flight 대기 중 트랜잭션 미시작 단언용. */
  function countingTransactions(): {
    readonly transactions: Pick<BankTransactionService, 'deposit' | 'withdraw'>
    readonly calls: () => number
  } {
    let calls = 0
    return {
      transactions: {
        deposit: (...args) => {
          calls++
          return service.deposit(...args)
        },
        withdraw: (...args) => {
          calls++
          return service.withdraw(...args)
        },
      },
      calls: () => calls,
    }
  }

  /** DB 캐릭터·은행 문서와 라이브 엔트리를 같은 gold로 시드한다(라이브 gold는 따로 줄 수 있다). */
  async function seed(opts: {
    dbCharGold: number
    liveGold?: number
    bankGold?: number
  }): Promise<Character> {
    const stored = makeCharacter({ _id: CHAR_ID, gold: opts.dbCharGold })
    await db.collection<Character>('characters').insertOne(stored)
    await db
      .collection<BankAccount>('bankAccounts')
      .insertOne(makeBank({ gold: opts.bankGold ?? 1000 }))
    const live: Character = { ...stored, gold: opts.liveGold ?? opts.dbCharGold }
    registry.register({ character: live, inventory: [] })
    return live
  }

  /** 실제 DB의 (캐릭터, 은행) 문서를 원시 조회한다. */
  async function readDb(): Promise<{ char: Character; bank: BankAccount }> {
    const [char, bank] = await Promise.all([
      db.collection<Character>('characters').findOne({ _id: CHAR_ID }),
      db.collection<BankAccount>('bankAccounts').findOne({ _id: BANK_ID }),
    ])
    if (char === null || bank === null) throw new Error('시드 문서가 없습니다')
    return { char, bank }
  }

  function liveCharacter(): Character {
    const live = registry.get(CHAR_ID)
    if (live === undefined) throw new Error('라이브 엔트리가 없습니다')
    return live.character
  }

  async function shutdown(): Promise<void> {
    engineDisposed = true
    await engine.shutdown()
  }

  it('I1 registry에 옛 스냅샷(gold 1000)이 대기 중일 때 300 입금하면 shutdown 뒤 DB 캐릭터 700·은행 +300', async () => {
    await seed({ dbCharGold: 1000 })
    // 옛 스냅샷 — 입금 전 마킹(gold 1000)이 아직 flush되지 않았다.
    markCharacterDirty(CHAR_ID, liveCharacter())
    const coordinator = makeCoordinator()

    const result = coordinator.deposit(CHAR_ID, BANK_ID, 300)
    // fence 중 flush tick — 캐릭터 키는 건너뛰어 옛 스냅샷이 커밋 뒤에 착지하지 못한다.
    clock.tick()
    await result
    // fence 중 tick이 캐릭터 키를 checkout하지 않았다 — 옛 스냅샷은 registry에 보류됐다.
    expect(charWrites).toBe(0)
    await shutdown()

    const after = await readDb()
    expect(after.char.gold).toBe(700)
    expect(after.bank.gold).toBe(1300)
    expect(liveCharacter().gold).toBe(700)
  })

  it.each([
    { label: '입금', amount: 300, charGold: 700, bankGold: 1300 },
    { label: '출금', amount: 200, charGold: 1200, bankGold: 800 },
  ] as const)(
    'I2 $label: 옛 스냅샷이 in-flight일 때 실행하면 gate 해제·shutdown 뒤 DB가 커밋 결과다',
    async ({ label, amount, charGold, bankGold }) => {
      await seed({ dbCharGold: 1000 })
      markCharacterDirty(CHAR_ID, liveCharacter())
      const gate = { entered: deferred(), release: deferred() }
      nextCharWriteGate = gate
      clock.tick()
      // 옛 스냅샷(gold 1000) write가 저장소 호출 안에서 붙잡혔다(in-flight).
      await gate.entered.promise
      const writesBeforeFence = charWrites
      const counting = countingTransactions()
      const coordinator = makeCoordinator(counting.transactions)

      const result =
        label === '입금'
          ? coordinator.deposit(CHAR_ID, BANK_ID, amount)
          : coordinator.withdraw(CHAR_ID, BANK_ID, amount)
      const observed = track(result)
      // fence 중 flush tick — 캐릭터 키는 checkout되지 않는다.
      clock.tick()
      await barrier()
      // in-flight write가 끝나기 전에는 트랜잭션이 시작되지 않는다(open이 in-flight 종결을 기다림).
      expect(counting.calls()).toBe(0)
      expect(observed.settled()).toBe(false)
      expect((await readDb()).bank.gold).toBe(1000)

      gate.release.resolve()
      await result
      expect(charWrites).toBe(writesBeforeFence)
      await shutdown()

      const after = await readDb()
      expect(after.char.gold).toBe(charGold)
      expect(after.bank.gold).toBe(bankGold)
      expect(liveCharacter().gold).toBe(charGold)
    },
  )

  it('I3 트랜잭션 공급 직전에 health-pulse 마킹이 끼어도 shutdown 뒤 DB가 커밋 금화 + 라이브 hp다', async () => {
    const seeded = await seed({ dbCharGold: 1000 })
    const pulsedHp = seeded.hpCurrent - 5
    let pulses = 0
    // 데코레이터 — 공급 함수 호출 직전(트랜잭션 콜백 안)에 health-pulse 형태 마킹을 1회 끼운다.
    const transactions: Pick<BankTransactionService, 'deposit' | 'withdraw'> = {
      deposit: (characterId, bankAccountId, amount, supply) =>
        service.deposit(characterId, bankAccountId, amount, () => {
          if (pulses === 0) {
            pulses++
            const live = registry.get(characterId)
            if (live === undefined) throw new Error('라이브 엔트리가 없습니다')
            const character: Character = { ...live.character, hpCurrent: pulsedHp }
            registry.register({ ...live, character })
            markCharacterDirty(characterId, character)
            // fence 중 flush tick — 보류되어 커밋 전 금화로 착지하지 않는다.
            clock.tick()
          }
          return supply()
        }),
      withdraw: (...args) => service.withdraw(...args),
    }
    const coordinator = makeCoordinator(transactions)

    await coordinator.deposit(CHAR_ID, BANK_ID, 300)
    // fence 중 tick이 health-pulse 스냅샷을 checkout하지 않았다.
    expect(charWrites).toBe(0)
    await shutdown()

    expect(pulses).toBe(1)
    const after = await readDb()
    expect(after.char.gold).toBe(700)
    expect(after.char.hpCurrent).toBe(pulsedHp)
    expect(after.bank.gold).toBe(1300)
    expect(liveCharacter()).toMatchObject({ gold: 700, hpCurrent: pulsedHp })
  })

  it('I4 라이브 0·DB 1000에서 1000 입금은 InsufficientFundsError를 동기로 던지고 은행·DB 캐릭터가 불변이다', async () => {
    await seed({ dbCharGold: 1000, liveGold: 0 })
    const coordinator = makeCoordinator()

    expect(() => coordinator.deposit(CHAR_ID, BANK_ID, 1000)).toThrow(InsufficientFundsError)
    await shutdown()

    const after = await readDb()
    expect(after.char.gold).toBe(1000)
    expect(after.bank.gold).toBe(1000)
    expect(liveCharacter().gold).toBe(0)
  })

  it('I5 라이브 1000·DB 0에서 1000 입금은 성공하고 DB 캐릭터 0·은행 +1000이다', async () => {
    await seed({ dbCharGold: 0, liveGold: 1000 })
    const coordinator = makeCoordinator()

    await coordinator.deposit(CHAR_ID, BANK_ID, 1000)
    await shutdown()

    const after = await readDb()
    expect(after.char.gold).toBe(0)
    expect(after.bank.gold).toBe(2000)
    expect(liveCharacter().gold).toBe(0)
  })

  it('I6 입금: 커밋 직후·재마킹 flush 전에 엔진을 버려도 DB (캐릭터+은행) 합이 보존된다', async () => {
    await seed({ dbCharGold: 1000 })
    // 옛 스냅샷(gold 1000)을 registry에 대기시킨다 — 커밋 뒤 재마킹이 이 옛 엔트리를 대체하고,
    // 크래시라 어느 쪽도 flush되지 않는다.
    markCharacterDirty(CHAR_ID, liveCharacter())
    const before = await readDb()
    const coordinator = makeCoordinator()

    await coordinator.deposit(CHAR_ID, BANK_ID, 300)
    // 크래시 모사 — shutdown 없이 엔진을 버린다(옛 엔트리를 대체한 재마킹이 flush되지 않은 채 남는다).
    engineDisposed = true

    const after = await readDb()
    expect(after.char.gold + after.bank.gold).toBe(before.char.gold + before.bank.gold)
    expect(after.char.gold).toBe(700)
    expect(after.bank.gold).toBe(1300)
  })

  it('I6 출금: 커밋 직후·재마킹 flush 전에 엔진을 버려도 DB (캐릭터+은행) 합이 보존된다', async () => {
    await seed({ dbCharGold: 1000 })
    markCharacterDirty(CHAR_ID, liveCharacter())
    const before = await readDb()
    const coordinator = makeCoordinator()

    await coordinator.withdraw(CHAR_ID, BANK_ID, 400)
    engineDisposed = true

    const after = await readDb()
    expect(after.char.gold + after.bank.gold).toBe(before.char.gold + before.bank.gold)
    expect(after.char.gold).toBe(1400)
    expect(after.bank.gold).toBe(600)
  })

  describe('I7 fence 중 release 후 재진입 hydrate', () => {
    /** 실제 엔진 peekPending·whenUnfenced에 연결한 진입 코어. */
    function makeEntry() {
      const logger = { warn: vi.fn(), error: vi.fn() }
      const findById = vi.spyOn(charRepo, 'findById')
      const entry = createLiveCharacterEntry({
        characterRepo: charRepo,
        liveRegistry: registry,
        resolveRoom: () => undefined,
        onRoomEntered: () => undefined,
        onRoomLeft: () => undefined,
        broadcastJoin: () => undefined,
        broadcastLeave: () => undefined,
        peekPendingCharacter: (id) => engine.peekPending('characters', id),
        peekPendingObjects: () => engine.peekPendingObjects(),
        whenUnfenced: (id) => engine.whenUnfenced('characters', id),
        now: () => 0,
        shiftTimers: (character) => character,
        logger,
      })
      return { entry, logger, findById }
    }

    /** 세션 release 모사 — 라이브 객체로 종료 마킹한 뒤 진입 코어 release로 라이브를 뺀다. */
    function releaseSession(entry: ReturnType<typeof makeEntry>['entry']): void {
      markCharacterDirty(CHAR_ID, liveCharacter())
      entry.release(CHAR_ID)
    }

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('I7 입금: 해제 전에는 hydrate가 미해결이고 해제 뒤 커밋 금화로 resolve한다', async () => {
      await seed({ dbCharGold: 1000 })
      const { entry, logger, findById } = makeEntry()
      const gated = gatedTransactions()
      const coordinator = makeCoordinator(gated.transactions)

      const result = coordinator.deposit(CHAR_ID, BANK_ID, 300)
      await gated.entered.promise
      releaseSession(entry)
      expect(registry.get(CHAR_ID)).toBeUndefined()

      const hydrating = entry.hydrate(CHAR_ID)
      const observed = track(hydrating)
      await barrier()
      expect(observed.settled()).toBe(false)
      expect(findById).not.toHaveBeenCalled()

      gated.release.resolve()
      await result
      const live = await hydrating

      expect(live.character.gold).toBe(700)
      expect(logger.error).not.toHaveBeenCalled()
      const after = await readDb()
      expect(after.char.gold).toBe(700)
      expect(after.bank.gold).toBe(1300)
    })

    it('I7 출금: 해제 전에는 hydrate가 미해결이고 해제 뒤 커밋 금화(보류 스냅샷 +amt)로 resolve한다', async () => {
      await seed({ dbCharGold: 1000 })
      const { entry, logger, findById } = makeEntry()
      const gated = gatedTransactions()
      const coordinator = makeCoordinator(gated.transactions)

      const result = coordinator.withdraw(CHAR_ID, BANK_ID, 200)
      await gated.entered.promise
      releaseSession(entry)

      const hydrating = entry.hydrate(CHAR_ID)
      const observed = track(hydrating)
      await barrier()
      expect(observed.settled()).toBe(false)
      expect(findById).not.toHaveBeenCalled()

      gated.release.resolve()
      await result
      const live = await hydrating

      expect(live.character.gold).toBe(1200)
      expect(logger.error).not.toHaveBeenCalled()
      const after = await readDb()
      expect(after.char.gold).toBe(1200)
      expect(after.bank.gold).toBe(800)
    })
  })
})
