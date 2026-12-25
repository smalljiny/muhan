import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest'
import { MongoError } from 'mongodb'
import type { Character } from 'shared'
import type { CharacterRepository } from '../repo/characterRepository.js'
import type { BankRepository } from '../repo/bankRepository.js'
import type { WorldRepository } from '../repo/worldRepository.js'
import type { ObjectRepository } from '../repo/objectRepository.js'
import { NOOP_LOGGER } from '../save/logger.js'
import { SaveEngine } from '../save/saveEngine.js'
import { SaveEngineShuttingDownError, type FenceHandle, type FenceKey } from '../save/keyFence.js'
import { FakeClock } from '../util/clock.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import {
  createMarkCharacterDirty,
  createRebaseCharacterSnapshotGold,
  type RawMarkDirty,
} from '../world/markCharacterDirty.js'
import { BankCapExceededError, InsufficientFundsError } from './bankTransactionService.js'
import {
  BankCommitUnknownError,
  BankOperationInProgressError,
  CharacterNotLiveError,
  BankGoldCoordinator,
} from './bankGoldCoordinator.js'

/**
 * BankGoldCoordinator — 라이브 판정 → fence 동기 등록 → 예약 → 트랜잭션 → 반영·재마킹 → 해제
 * (bank-write-behind-coordination 스펙 §3.3·§3.4, D6·D9·D11·D16·D17).
 *
 * 트랜잭션 서비스만 fake로 두고, fence·보류·flush는 실제 SaveEngine(mock 어댑터·FakeClock), 라이브
 * 상태는 실제 레지스트리로 관측한다.
 */

/** 백그라운드 워커가 진행하도록 남은 microtask/macrotask를 비운다. */
const barrier = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** 즉시 resolve하는 backoff sleep(비결정적 타이밍 제거). */
const immediate = (): Promise<void> => Promise.resolve()

/** 게이트 — fake 트랜잭션이 기다릴 Promise와 그것을 여는 함수. */
function gate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void
  const promise = new Promise<void>((resolve) => {
    open = resolve
  })
  return { promise, open }
}

const CHAR_ID = 'char-1'
const BANK_ID = 'bank-1'
const OTHER_CHAR_ID = 'char-2'
const OTHER_BANK_ID = 'bank-2'

type Supplier = () => number
type TxFn = (
  characterId: string,
  bankAccountId: string,
  amount: number,
  supply: Supplier,
) => Promise<{ readonly bankGold: number }>
type ReadBankGoldFn = (bankAccountId: string) => Promise<number>

/** 드라이버가 커밋 결과를 모를 때 던지는 형태의 오류(`UnknownTransactionCommitResult` 라벨). */
function uncertainCommitError(): MongoError {
  const error = new MongoError('커밋 결과 불확실')
  error.addErrorLabel('UnknownTransactionCommitResult')
  return error
}

/**
 * fake 트랜잭션 서비스. 실제 서비스처럼 콜백(시도)마다 공급 함수를 부르고, 공급 함수의 throw는
 * abort(reject)가 된다. 게이트·시도 횟수·시도 사이 훅·실패를 제어한다. 은행 잔고(`bankGold`)를
 * 들고 있어 커밋이면 ±amt를 반영하고, `readBankGold`는 그 값을 돌려준다. `uncertain`이면 커밋
 * (`commit`) 또는 abort(`abort`) 뒤 커밋 결과 불확실 오류를 던진다.
 */
function makeFakeTransactions() {
  const supplied: number[] = []
  const control: {
    attempts: number
    fail: Error | undefined
    gate: Promise<void> | undefined
    betweenAttempts: (() => void) | undefined
    afterSupply: (() => void) | undefined
    bankGold: number
    uncertain: 'commit' | 'abort' | undefined
  } = {
    attempts: 1,
    fail: undefined,
    gate: undefined,
    betweenAttempts: undefined,
    afterSupply: undefined,
    bankGold: 5000,
    uncertain: undefined,
  }
  const run =
    (sign: 1 | -1): TxFn =>
    async (_characterId, _bankAccountId, amount, supply) => {
      if (control.gate !== undefined) await control.gate
      for (let i = 0; i < control.attempts; i++) {
        if (i > 0) control.betweenAttempts?.()
        supplied.push(supply())
      }
      control.afterSupply?.()
      if (control.fail !== undefined) throw control.fail
      if (control.uncertain === 'abort') throw uncertainCommitError()
      control.bankGold += sign * amount
      if (control.uncertain === 'commit') throw uncertainCommitError()
      return { bankGold: control.bankGold }
    }
  return {
    deposit: vi.fn<TxFn>(run(1)),
    withdraw: vi.fn<TxFn>(run(-1)),
    readBankGold: vi.fn<ReadBankGoldFn>(() => Promise.resolve(control.bankGold)),
    supplied,
    control,
  }
}

describe('BankGoldCoordinator', () => {
  let clock: FakeClock
  let charUpdate: Mock<(id: string, patch: unknown) => Promise<void>>
  let engine: SaveEngine
  let registry: LiveCharacterRegistry
  let rawMarkDirty: Mock<RawMarkDirty>
  let tx: ReturnType<typeof makeFakeTransactions>
  let openFenceSpy: Mock<(keys: readonly FenceKey[]) => Promise<FenceHandle>>
  /** 재마킹·release·마이크로태스크 관측 순서. */
  let order: string[]
  let coordinator: BankGoldCoordinator
  let coordinatorLogger: {
    error: Mock<(context: Record<string, unknown>, message: string) => void>
  }
  /** 재조회 대기 seam — 기본은 즉시 끝나고, 받은 ms를 기록한다. */
  let wait: Mock<(ms: number) => Promise<void>>

  function liveGold(id = CHAR_ID): number | undefined {
    return registry.get(id)?.character.gold
  }

  function pendingGold(id = CHAR_ID): unknown {
    return (engine.peekPending('characters', id) as { gold?: unknown } | undefined)?.gold
  }

  function charWrites(id = CHAR_ID): unknown[] {
    return charUpdate.mock.calls.filter(([callId]) => callId === id).map(([, patch]) => patch)
  }

  async function flush(): Promise<void> {
    clock.tick()
    await barrier()
  }

  function registerLive(character: Character): void {
    registry.register({ character, inventory: [] })
  }

  /** 세션 release 모사 — 라이브 객체로 마킹한 뒤 레지스트리에서 뺀다. */
  function releaseSession(id = CHAR_ID): void {
    const live = registry.get(id)
    if (live === undefined) throw new Error('라이브 엔트리가 없다')
    markCharacterDirty(id, live.character)
    registry.remove(id)
  }

  /** 테스트가 직접 쓰는 markCharacterDirty(조정기 관측 순서에 섞이지 않는다). */
  let markCharacterDirty: ReturnType<typeof createMarkCharacterDirty>

  beforeEach(() => {
    clock = new FakeClock()
    charUpdate = vi.fn<(id: string, patch: unknown) => Promise<void>>(() => Promise.resolve())
    engine = new SaveEngine(
      { updateById: charUpdate } as unknown as CharacterRepository,
      { updateById: vi.fn(() => Promise.resolve()) } as unknown as BankRepository,
      { upsert: vi.fn(() => Promise.resolve()) } as unknown as WorldRepository,
      {
        deleteIfExists: vi.fn(() => Promise.resolve()),
        upsert: vi.fn(() => Promise.resolve()),
      } as unknown as ObjectRepository,
      NOOP_LOGGER,
      { clock, queueOptions: { sleep: immediate } },
    )
    engine.start()
    registry = createLiveCharacterRegistry()
    rawMarkDirty = vi.fn<RawMarkDirty>((collection, id, snapshot) => {
      engine.markDirty(collection, id, snapshot)
    })
    markCharacterDirty = createMarkCharacterDirty((collection, id, snapshot) => {
      engine.markDirty(collection, id, snapshot)
    })
    const coordinatorMark = createMarkCharacterDirty(rawMarkDirty)
    const coordinatorRebase = createRebaseCharacterSnapshotGold(rawMarkDirty, NOOP_LOGGER)
    order = []
    /** 재마킹이 같은 동기 블록에서 release되는지 보려고, 재마킹 직후 마이크로태스크를 예약한다. */
    const observeMark = (label: string): void => {
      order.push(label)
      queueMicrotask(() => order.push('microtask'))
    }
    openFenceSpy = vi.fn((keys: readonly FenceKey[]) =>
      engine.openFence(keys).then((handle) => ({
        release: () => {
          order.push('release')
          handle.release()
        },
      })),
    )
    tx = makeFakeTransactions()
    coordinatorLogger = { error: vi.fn() }
    wait = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve())
    coordinator = new BankGoldCoordinator({
      liveRegistry: registry,
      fence: { openFence: openFenceSpy },
      peekPendingCharacter: (id) => engine.peekPending('characters', id),
      markCharacterDirty: (id, character) => {
        observeMark('mark')
        coordinatorMark(id, character)
      },
      rebaseCharacterSnapshotGold: (id, pending, gold) => {
        observeMark('rebase')
        return coordinatorRebase(id, pending, gold)
      },
      transactions: { deposit: tx.deposit, withdraw: tx.withdraw, readBankGold: tx.readBankGold },
      logger: coordinatorLogger,
      wait,
    })
    registerLive(makeCharacter({ _id: CHAR_ID, gold: 1000 }))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('입금', () => {
    it('동기 구간에서 fence를 연 뒤 라이브 금화를 예약 차감하고, 커밋하면 기준 문서를 재마킹한다', async () => {
      const result = coordinator.deposit(CHAR_ID, BANK_ID, 300)

      // 첫 await 전 — fence 등록과 예약이 이미 끝났다(D6·D17).
      expect(openFenceSpy).toHaveBeenCalledWith([
        { collection: 'characters', id: CHAR_ID },
        { collection: 'bankAccounts', id: BANK_ID },
      ])
      expect(liveGold()).toBe(700)
      expect(rawMarkDirty).not.toHaveBeenCalled()

      await result

      expect(tx.deposit).toHaveBeenCalledWith(CHAR_ID, BANK_ID, 300, expect.any(Function))
      expect(tx.supplied).toEqual([700])
      expect(liveGold()).toBe(700)
      expect(pendingGold()).toBe(700)
      expect(order).toEqual(['mark', 'release', 'microtask'])
      await flush()
      expect(charWrites()).toEqual([expect.objectContaining({ gold: 700 })])
    })

    it('트랜잭션이 abort하면 예약을 +amt 환불·재마킹하고 오류를 돌려준다', async () => {
      const failure = new BankCapExceededError(BANK_ID, 300)
      tx.control.fail = failure

      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).rejects.toBe(failure)

      expect(liveGold()).toBe(1000)
      expect(pendingGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
    })

    it('라이브 금화가 부족하면 트랜잭션·fence·마킹 없이 InsufficientFundsError를 동기로 던진다', () => {
      registerLive(makeCharacter({ _id: CHAR_ID, gold: 100 }))

      expect(() => coordinator.deposit(CHAR_ID, BANK_ID, 300)).toThrow(InsufficientFundsError)

      expect(tx.deposit).not.toHaveBeenCalled()
      expect(openFenceSpy).not.toHaveBeenCalled()
      expect(liveGold()).toBe(100)
      expect(rawMarkDirty).not.toHaveBeenCalled()
    })

    it('라이브 금화와 같은 금액은 입금할 수 있다(경계)', async () => {
      await coordinator.deposit(CHAR_ID, BANK_ID, 1000)

      expect(tx.supplied).toEqual([0])
      expect(liveGold()).toBe(0)
    })
  })

  describe('출금', () => {
    it('동기 구간에서 라이브 금화를 바꾸지 않고, 커밋한 뒤에만 +amt를 등록·재마킹한다', async () => {
      const result = coordinator.withdraw(CHAR_ID, BANK_ID, 300)

      expect(openFenceSpy).toHaveBeenCalledWith([
        { collection: 'characters', id: CHAR_ID },
        { collection: 'bankAccounts', id: BANK_ID },
      ])
      expect(liveGold()).toBe(1000)

      await result

      expect(tx.withdraw).toHaveBeenCalledWith(CHAR_ID, BANK_ID, 300, expect.any(Function))
      expect(tx.supplied).toEqual([1300])
      expect(liveGold()).toBe(1300)
      expect(pendingGold()).toBe(1300)
      expect(order).toEqual(['mark', 'release', 'microtask'])
    })

    it('트랜잭션이 abort하면 금화를 바꾸지 않고 라이브를 재마킹한 뒤 해제하고 오류를 돌려준다', async () => {
      const failure = new InsufficientFundsError('bankAccounts', BANK_ID, 300)
      tx.control.fail = failure

      await expect(coordinator.withdraw(CHAR_ID, BANK_ID, 300)).rejects.toBe(failure)

      expect(liveGold()).toBe(1000)
      expect(pendingGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
    })

    it('abort 뒤 fence 전부터 registry에 있던 키는 라이브 내용으로 다음 flush에 영속된다', async () => {
      const live = registry.get(CHAR_ID)?.character as Character
      markCharacterDirty(CHAR_ID, live)
      registerLive({ ...live, hpCurrent: 7 })
      tx.control.fail = new InsufficientFundsError('bankAccounts', BANK_ID, 300)

      await expect(coordinator.withdraw(CHAR_ID, BANK_ID, 300)).rejects.toThrow(
        InsufficientFundsError,
      )
      await flush()

      expect(charWrites()).toEqual([expect.objectContaining({ hpCurrent: 7, gold: 1000 })])
    })

    it('open이 취소한 큐 pending 스냅샷(registry 비어 있음)도 abort 재마킹으로 저장 경로에 돌아온다', async () => {
      // 다른 캐릭터 write를 게이트로 붙잡아 CHAR_ID 엔트리가 큐 pending에 머물게 한다.
      const otherGate = gate()
      charUpdate.mockImplementation((id) =>
        id === OTHER_CHAR_ID ? otherGate.promise : Promise.resolve(),
      )
      const live = registry.get(CHAR_ID)?.character as Character
      markCharacterDirty(OTHER_CHAR_ID, makeCharacter({ _id: OTHER_CHAR_ID }))
      markCharacterDirty(CHAR_ID, { ...live, hpCurrent: 7 })
      registerLive({ ...live, hpCurrent: 7 })
      await flush()
      expect(engine.peekPending('characters', CHAR_ID)).toBeDefined()
      expect(charWrites()).toEqual([])
      tx.control.fail = new InsufficientFundsError('bankAccounts', BANK_ID, 300)

      await expect(coordinator.withdraw(CHAR_ID, BANK_ID, 300)).rejects.toThrow(
        InsufficientFundsError,
      )
      otherGate.open()
      await flush()

      expect(charWrites()).toEqual([expect.objectContaining({ hpCurrent: 7, gold: 1000 })])
    })
  })

  describe('동기 가드', () => {
    it.each([0, -1, 1.5, Number.NaN])('금액 %s는 동기로 거부한다', (amount) => {
      expect(() => coordinator.deposit(CHAR_ID, BANK_ID, amount)).toThrow()
      expect(() => coordinator.withdraw(CHAR_ID, BANK_ID, amount)).toThrow()
      expect(openFenceSpy).not.toHaveBeenCalled()
      expect(liveGold()).toBe(1000)
    })

    it('빈 id는 동기로 거부한다', () => {
      expect(() => coordinator.deposit('', BANK_ID, 1)).toThrow()
      expect(() => coordinator.deposit(CHAR_ID, '', 1)).toThrow()
      expect(() => coordinator.withdraw('', BANK_ID, 1)).toThrow()
      expect(() => coordinator.withdraw(CHAR_ID, '', 1)).toThrow()
      expect(openFenceSpy).not.toHaveBeenCalled()
    })

    it('라이브 엔트리가 없으면 CharacterNotLiveError를 동기로 던진다', () => {
      registry.remove(CHAR_ID)

      expect(() => coordinator.deposit(CHAR_ID, BANK_ID, 1)).toThrow(CharacterNotLiveError)
      expect(() => coordinator.withdraw(CHAR_ID, BANK_ID, 1)).toThrow(CharacterNotLiveError)
      expect(openFenceSpy).not.toHaveBeenCalled()
    })
  })

  describe('동시 작업 거부(D11)', () => {
    it('같은 캐릭터에 진행 중인 작업이 있으면 BankOperationInProgressError를 동기로 던지고 예약하지 않는다', async () => {
      const g = gate()
      tx.control.gate = g.promise
      const first = coordinator.deposit(CHAR_ID, BANK_ID, 300)
      expect(liveGold()).toBe(700)

      expect(() => coordinator.deposit(CHAR_ID, BANK_ID, 100)).toThrow(BankOperationInProgressError)
      expect(() => coordinator.withdraw(CHAR_ID, BANK_ID, 100)).toThrow(
        BankOperationInProgressError,
      )
      expect(liveGold()).toBe(700)

      g.open()
      await first
      expect(tx.deposit).toHaveBeenCalledTimes(1)
      expect(tx.withdraw).not.toHaveBeenCalled()
    })

    it('다른 캐릭터의 작업은 독립적으로 진행된다', async () => {
      registerLive(makeCharacter({ _id: OTHER_CHAR_ID, gold: 500 }))
      const g = gate()
      tx.control.gate = g.promise
      const first = coordinator.deposit(CHAR_ID, BANK_ID, 300)
      const second = coordinator.deposit(OTHER_CHAR_ID, OTHER_BANK_ID, 200)

      g.open()
      await Promise.all([first, second])
      expect(liveGold()).toBe(700)
      expect(liveGold(OTHER_CHAR_ID)).toBe(300)
    })
  })

  describe('openFence 실패 시 예약 없음', () => {
    it('진행 중 fence가 있는 캐릭터의 입금·출금은 라이브 불변·마킹 0건으로 거부된다', async () => {
      const held = await engine.openFence([{ collection: 'characters', id: CHAR_ID }])

      expect(() => coordinator.deposit(CHAR_ID, BANK_ID, 300)).toThrow(BankOperationInProgressError)
      expect(() => coordinator.withdraw(CHAR_ID, BANK_ID, 300)).toThrow(
        BankOperationInProgressError,
      )

      expect(liveGold()).toBe(1000)
      expect(rawMarkDirty).not.toHaveBeenCalled()
      expect(tx.deposit).not.toHaveBeenCalled()
      expect(tx.withdraw).not.toHaveBeenCalled()
      held.release()
    })

    it('shutdown이 시작된 뒤의 입금·출금은 SaveEngineShuttingDownError를 그대로 동기로 던지고 바뀐 것이 없다', async () => {
      await engine.shutdown()

      expect(() => coordinator.deposit(CHAR_ID, BANK_ID, 300)).toThrow(SaveEngineShuttingDownError)
      expect(() => coordinator.withdraw(CHAR_ID, BANK_ID, 300)).toThrow(SaveEngineShuttingDownError)

      expect(liveGold()).toBe(1000)
      expect(rawMarkDirty).not.toHaveBeenCalled()
      expect(tx.deposit).not.toHaveBeenCalled()
      expect(tx.withdraw).not.toHaveBeenCalled()
    })
  })

  describe('공급 값 재계산', () => {
    it('입금 콜백이 재시도되면 시도마다 그 시점 라이브 금화를 다시 읽는다', async () => {
      tx.control.attempts = 2
      tx.control.betweenAttempts = () => {
        const live = registry.get(CHAR_ID)
        if (live !== undefined) registerLive({ ...live.character, gold: live.character.gold - 50 })
      }

      await coordinator.deposit(CHAR_ID, BANK_ID, 300)

      expect(tx.supplied).toEqual([700, 650])
      expect(pendingGold()).toBe(650)
    })

    it('출금 콜백이 재시도되면 시도마다 그 시점 라이브 금화 + amt를 공급한다', async () => {
      tx.control.attempts = 2
      tx.control.betweenAttempts = () => {
        const live = registry.get(CHAR_ID)
        if (live !== undefined) registerLive({ ...live.character, gold: live.character.gold + 20 })
      }

      await coordinator.withdraw(CHAR_ID, BANK_ID, 300)

      expect(tx.supplied).toEqual([1300, 1320])
      expect(liveGold()).toBe(1320)
    })
  })

  describe('fence 중 세션 release — 보류 스냅샷이 기준 문서', () => {
    // order는 조정기의 재마킹·release만 기록한다(테스트의 세션 release 마킹은 섞이지 않는다).
    it.each([
      { op: 'deposit', fail: false, supplied: 700, final: 700, order: ['release'] },
      { op: 'deposit', fail: true, supplied: 700, final: 1000, order: ['rebase', 'release', 'microtask'] },
      { op: 'withdraw', fail: false, supplied: 1300, final: 1300, order: ['rebase', 'release', 'microtask'] },
      { op: 'withdraw', fail: true, supplied: 1300, final: 1000, order: ['release'] },
    ] as const)(
      '$op (abort=$fail) → 최종 보류 스냅샷 gold $final',
      async ({ op, fail, supplied, final, order: expectedOrder }) => {
        const g = gate()
        tx.control.gate = g.promise
        if (fail) tx.control.fail = new Error('abort')
        const result = coordinator[op](CHAR_ID, BANK_ID, 300)
        await barrier() // open 대기를 지나 트랜잭션 게이트에서 멈춘다

        releaseSession()
        g.open()
        if (fail) await expect(result).rejects.toThrow('abort')
        else await result

        expect(tx.supplied).toEqual([supplied])
        expect(registry.has(CHAR_ID)).toBe(false)
        expect(pendingGold()).toBe(final)
        expect(order).toEqual(expectedOrder)
        await flush()
        expect(charWrites().at(-1)).toEqual(expect.objectContaining({ gold: final }))
      },
    )
  })

  describe('금화를 반영할 수 없는 보류 스냅샷', () => {
    it.each([
      { name: 'gold 키 없음', snapshot: { hpCurrent: 7 } },
      { name: 'gold 타입 손상', snapshot: { hpCurrent: 7, gold: 'broken' } },
    ])(
      '$name — 입금 abort 환불은 스냅샷을 그대로 두고 error 1건을 남긴다',
      async ({ snapshot }) => {
        const g = gate()
        tx.control.gate = g.promise
        const result = coordinator.deposit(CHAR_ID, BANK_ID, 300)
        await barrier()
        registry.remove(CHAR_ID)
        engine.markDirty('characters', CHAR_ID, snapshot)
        rawMarkDirty.mockClear()

        g.open()
        await expect(result).rejects.toThrow('보류 스냅샷의 gold를 읽을 수 없습니다')

        expect(order).toEqual(['release'])
        expect(rawMarkDirty).not.toHaveBeenCalled()
        expect(engine.peekPending('characters', CHAR_ID)).toEqual(snapshot)
        expect(coordinatorLogger.error).toHaveBeenCalledTimes(1)
        expect(coordinatorLogger.error).toHaveBeenCalledWith(
          { characterId: CHAR_ID, reason: 'deposit-refund', delta: 300 },
          expect.any(String),
        )
      },
    )

    it('출금 커밋 크레딧도 gold 키 없는 스냅샷이면 반영하지 않고 error를 남긴다', async () => {
      const g = gate()
      tx.control.gate = g.promise
      tx.control.afterSupply = () => {
        registry.remove(CHAR_ID)
        engine.markDirty('characters', CHAR_ID, { hpCurrent: 7 })
      }
      const result = coordinator.withdraw(CHAR_ID, BANK_ID, 300)
      await barrier()
      g.open()
      await result

      expect(engine.peekPending('characters', CHAR_ID)).toEqual({ hpCurrent: 7 })
      expect(coordinatorLogger.error).toHaveBeenCalledWith(
        { characterId: CHAR_ID, reason: 'withdraw-credit', delta: 300 },
        expect.any(String),
      )
    })
  })

  describe('기준 문서 없음', () => {
    it('공급 시점에 라이브도 보류 스냅샷도 없으면 공급 함수가 throw해 abort하고 환불 마킹이 없다', async () => {
      const g = gate()
      tx.control.gate = g.promise
      const result = coordinator.deposit(CHAR_ID, BANK_ID, 300)
      await barrier()
      registry.remove(CHAR_ID)

      g.open()
      await expect(result).rejects.toThrow()

      expect(tx.supplied).toEqual([])
      expect(rawMarkDirty).not.toHaveBeenCalled()
      expect(order).toEqual(['release'])
    })

    it('공급 뒤 커밋 전에 기준 문서가 사라지면 커밋 후 재마킹하지 않는다', async () => {
      tx.control.afterSupply = () => registry.remove(CHAR_ID)

      await coordinator.withdraw(CHAR_ID, BANK_ID, 300)

      expect(tx.supplied).toEqual([1300])
      expect(rawMarkDirty).not.toHaveBeenCalled()
      expect(order).toEqual(['release'])
    })
  })

  describe('은행 잔고 반환', () => {
    it('입금 커밋이면 서비스가 돌려준 은행 잔고를 돌려준다', async () => {
      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).resolves.toEqual({ bankGold: 5300 })
    })

    it('출금 커밋이면 서비스가 돌려준 은행 잔고를 돌려준다', async () => {
      await expect(coordinator.withdraw(CHAR_ID, BANK_ID, 300)).resolves.toEqual({ bankGold: 4700 })
    })
  })

  describe('트랜잭션 전 잔고 조회', () => {
    it.each(['deposit', 'withdraw'] as const)(
      '%s — open 대기 → readBankGold 1회 → 트랜잭션 순서로 부른다',
      async (op) => {
        const calls: string[] = []
        openFenceSpy.mockImplementation((keys) => {
          calls.push('openFence')
          return engine.openFence(keys).then((handle) => {
            calls.push('opened')
            return handle
          })
        })
        tx.readBankGold.mockImplementation((id) => {
          calls.push(`read:${id}`)
          return Promise.resolve(tx.control.bankGold)
        })
        tx[op].mockImplementationOnce(() => {
          calls.push('transact')
          return Promise.resolve({ bankGold: 1 })
        })

        await coordinator[op](CHAR_ID, BANK_ID, 300)

        expect(calls).toEqual(['openFence', 'opened', `read:${BANK_ID}`, 'transact'])
        expect(tx.readBankGold).toHaveBeenCalledTimes(1)
      },
    )

    it('입금 전 잔고 조회가 실패하면 트랜잭션 없이 예약을 환불하고 그 오류로 reject한다', async () => {
      const failure = new Error('read failed')
      tx.readBankGold.mockRejectedValueOnce(failure)

      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).rejects.toBe(failure)

      expect(tx.deposit).not.toHaveBeenCalled()
      expect(liveGold()).toBe(1000)
      expect(pendingGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
    })

    it('출금 전 잔고 조회가 실패하면 트랜잭션 없이 라이브를 재마킹하고 그 오류로 reject한다', async () => {
      const failure = new Error('read failed')
      tx.readBankGold.mockRejectedValueOnce(failure)

      await expect(coordinator.withdraw(CHAR_ID, BANK_ID, 300)).rejects.toBe(failure)

      expect(tx.withdraw).not.toHaveBeenCalled()
      expect(liveGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
    })
  })

  describe('커밋 결과 불확실 판정(D9)', () => {
    it('입금 — 재조회가 before + amt면 커밋으로 반영하고 관측 잔고를 돌려준다', async () => {
      tx.control.uncertain = 'commit'

      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).resolves.toEqual({ bankGold: 5300 })

      expect(tx.readBankGold).toHaveBeenCalledTimes(2)
      expect(wait).toHaveBeenCalledWith(50)
      expect(liveGold()).toBe(700)
      expect(pendingGold()).toBe(700)
      expect(order).toEqual(['mark', 'release', 'microtask'])
      expect(coordinatorLogger.error).not.toHaveBeenCalled()
    })

    it('출금 — 재조회가 before − amt면 커밋으로 반영(+amt 크레딧)하고 관측 잔고를 돌려준다', async () => {
      tx.control.uncertain = 'commit'

      await expect(coordinator.withdraw(CHAR_ID, BANK_ID, 300)).resolves.toEqual({ bankGold: 4700 })

      expect(liveGold()).toBe(1300)
      expect(pendingGold()).toBe(1300)
      expect(order).toEqual(['mark', 'release', 'microtask'])
    })

    it('입금 — 재조회가 끝까지 before면 abort로 반영(환불)하고 원래 오류로 reject한다', async () => {
      tx.control.uncertain = 'abort'

      const error = await coordinator.deposit(CHAR_ID, BANK_ID, 300).catch((e: unknown) => e)

      expect(tx.readBankGold).toHaveBeenCalledTimes(4)
      expect(wait.mock.calls.map(([ms]) => ms)).toEqual([50, 100, 200])

      expect(error).toBeInstanceOf(MongoError)
      expect((error as MongoError).hasErrorLabel('UnknownTransactionCommitResult')).toBe(true)
      expect(liveGold()).toBe(1000)
      expect(pendingGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
      expect(coordinatorLogger.error).not.toHaveBeenCalled()
    })

    it('출금 — 재조회가 before면 abort로 반영(라이브 재마킹)하고 reject한다', async () => {
      tx.control.uncertain = 'abort'

      await expect(coordinator.withdraw(CHAR_ID, BANK_ID, 300)).rejects.toBeInstanceOf(MongoError)

      expect(liveGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
    })

    it('재조회가 처음에 before를 읽어도 다음 재조회가 before + amt면 커밋으로 반영한다', async () => {
      tx.control.uncertain = 'commit'
      tx.readBankGold
        .mockImplementationOnce(() => Promise.resolve(5000))
        .mockImplementationOnce(() => Promise.resolve(5000))

      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).resolves.toEqual({ bankGold: 5300 })

      expect(tx.readBankGold).toHaveBeenCalledTimes(3)
      expect(wait.mock.calls.map(([ms]) => ms)).toEqual([50, 100])
      expect(liveGold()).toBe(700)
      expect(coordinatorLogger.error).not.toHaveBeenCalled()
    })

    it('재조회가 before를 읽은 뒤 마지막 읽기가 실패하면 판정 불가 — abort 반영 + error 로그 + BankCommitUnknownError', async () => {
      tx.control.uncertain = 'abort'
      tx.readBankGold
        .mockImplementationOnce(() => Promise.resolve(5000))
        .mockImplementationOnce(() => Promise.resolve(5000))
        .mockRejectedValueOnce(new Error('read 2'))
        .mockRejectedValueOnce(new Error('read 3'))

      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).rejects.toBeInstanceOf(
        BankCommitUnknownError,
      )

      expect(tx.readBankGold).toHaveBeenCalledTimes(4)
      expect(liveGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
      expect(coordinatorLogger.error).toHaveBeenCalledTimes(1)
      expect(coordinatorLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ before: 5000, observed: null }),
        expect.any(String),
      )
    })

    it('재조회 중간 읽기가 실패해도 마지막 재조회가 before면 abort로 반영한다', async () => {
      tx.control.uncertain = 'abort'
      tx.readBankGold
        .mockImplementationOnce(() => Promise.resolve(5000))
        .mockRejectedValueOnce(new Error('read 1'))
        .mockImplementationOnce(() => Promise.resolve(5000))
        .mockImplementationOnce(() => Promise.resolve(5000))

      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).rejects.toBeInstanceOf(MongoError)

      expect(tx.readBankGold).toHaveBeenCalledTimes(4)
      expect(liveGold()).toBe(1000)
      expect(coordinatorLogger.error).not.toHaveBeenCalled()
    })

    it('재조회가 처음 두 번 실패하면 50·100·200ms 대기로 세 번째까지 읽어 판정한다', async () => {
      tx.control.uncertain = 'commit'
      tx.readBankGold
        .mockImplementationOnce(() => Promise.resolve(tx.control.bankGold))
        .mockRejectedValueOnce(new Error('read 1'))
        .mockRejectedValueOnce(new Error('read 2'))

      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).resolves.toEqual({ bankGold: 5300 })

      expect(tx.readBankGold).toHaveBeenCalledTimes(4)
      expect(wait.mock.calls.map(([ms]) => ms)).toEqual([50, 100, 200])
      expect(liveGold()).toBe(700)
    })

    it('관측값이 before도 before ± amt도 아니면 abort 반영 + error 로그 + BankCommitUnknownError', async () => {
      tx.control.uncertain = 'commit'
      tx.readBankGold
        .mockImplementationOnce(() => Promise.resolve(5000))
        .mockImplementationOnce(() => Promise.resolve(4321))

      const result = coordinator.deposit(CHAR_ID, BANK_ID, 300)

      await expect(result).rejects.toBeInstanceOf(BankCommitUnknownError)
      expect(liveGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
      expect(coordinatorLogger.error).toHaveBeenCalledTimes(1)
      expect(coordinatorLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          characterId: CHAR_ID,
          bankAccountId: BANK_ID,
          direction: 'deposit',
          amount: 300,
          before: 5000,
          observed: 4321,
        }),
        expect.any(String),
      )
    })

    it('재조회 3회가 모두 실패하면 abort 반영 + error 로그(관측값 없음) + BankCommitUnknownError', async () => {
      tx.control.uncertain = 'commit'
      tx.readBankGold
        .mockImplementationOnce(() => Promise.resolve(5000))
        .mockRejectedValueOnce(new Error('read 1'))
        .mockRejectedValueOnce(new Error('read 2'))
        .mockRejectedValueOnce(new Error('read 3'))

      await expect(coordinator.withdraw(CHAR_ID, BANK_ID, 300)).rejects.toBeInstanceOf(
        BankCommitUnknownError,
      )

      expect(tx.readBankGold).toHaveBeenCalledTimes(4)
      expect(liveGold()).toBe(1000)
      expect(order).toEqual(['mark', 'release', 'microtask'])
      expect(coordinatorLogger.error).toHaveBeenCalledTimes(1)
      expect(coordinatorLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          characterId: CHAR_ID,
          bankAccountId: BANK_ID,
          direction: 'withdraw',
          amount: 300,
          before: 5000,
          observed: null,
        }),
        expect.any(String),
      )
    })

    it('판정하는 동안 fence가 유지된다 — 재조회 대기 중에는 release되지 않는다', async () => {
      tx.control.uncertain = 'commit'
      const g = gate()
      wait.mockImplementationOnce(() => g.promise)

      const result = coordinator.deposit(CHAR_ID, BANK_ID, 300)
      await barrier()
      expect(wait).toHaveBeenCalledTimes(1)
      expect(order).toEqual([])
      expect(() => coordinator.withdraw(CHAR_ID, BANK_ID, 100)).toThrow(
        BankOperationInProgressError,
      )

      g.open()
      await result
      expect(order).toEqual(['mark', 'release', 'microtask'])
    })

    it('라벨 없는 오류는 재조회 없이 abort로 반영한다', async () => {
      const failure = new Error('plain abort')
      tx.control.fail = failure

      await expect(coordinator.deposit(CHAR_ID, BANK_ID, 300)).rejects.toBe(failure)

      expect(tx.readBankGold).toHaveBeenCalledTimes(1)
      expect(wait).not.toHaveBeenCalled()
      expect(liveGold()).toBe(1000)
    })
  })
})
