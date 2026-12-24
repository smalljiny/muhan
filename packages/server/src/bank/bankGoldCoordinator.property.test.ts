import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import fc from 'fast-check'
import { MongoError, type Db } from 'mongodb'
import { MAX_BANK_GOLD, type Character } from 'shared'
import { intInRangeArb } from 'shared/property/arbitraries.testutil'
import { expectAllSeen } from '../property/expectAllSeen.testutil.js'
import { resolvePropertySeed } from '../property/resolvePropertySeed.testutil.js'
import { createMongoTestDb, type MongoTestDb } from '../repo/mongoTestDb.testutil.js'
import type { SaveEngine } from '../save/saveEngine.js'
import { FakeClock } from '../util/clock.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { createLiveCharacterEntry, type LiveCharacterEntry } from '../world/liveCharacterEntry.js'
import { createMarkCharacterDirty, type MarkCharacterDirty } from '../world/markCharacterDirty.js'
import {
  BankCapExceededError,
  InsufficientFundsError,
  type BankTransactionService,
} from './bankTransactionService.js'
import {
  BankOperationInProgressError,
  CharacterNotLiveError,
  type BankGoldCoordinator,
  type BankGoldResult,
} from './bankGoldCoordinator.js'
import {
  BANK_ID,
  CHAR_ID,
  barrier,
  clearBankCoordinatorCollections,
  initBankCoordinatorRepos,
  makeBankGoldCoordinator,
  rawMarkDirty,
  readBankCoordinatorDb,
  seedBankCoordinatorDocs,
  startBankCoordinatorEngine,
  type BankCoordinatorRepos,
} from './bankGoldCoordinator.testutil.js'

/**
 * BankGoldCoordinator 금화 보존 property — 실제 MongoDB 단일노드 replica set·실제 저장소·SaveEngine·
 * BankTransactionService·진입 코어 위에서 무작위 명령열을 돌린 뒤 `shutdown()`하고 세 불변식을 단언한다
 * (bank-write-behind-coordination 스펙 §3.7 property, `docs/specs/property-testing.md` 규약).
 *
 * 1. DB 캐릭터 gold = 최종 라이브 gold(release 뒤면 마지막 보류 스냅샷 gold).
 * 2. DB (캐릭터 + 은행) gold 합 = 초기 합 + 은행과 무관한 금화 변화의 합.
 * 3. DB 은행 gold ∈ [0, MAX_BANK_GOLD].
 *
 * 불확실 변형(`uncertain`)은 트랜잭션 래퍼가 "실제 커밋 후" 또는 "abort 후(서비스 미호출)"
 * `UnknownTransactionCommitResult` 오류를 내게 해, 조정기의 잔고 재조회 판정(bank-command-wiring D9)이
 * 커밋·abort를 바르게 갈라 불변식을 지키는지 본다.
 *
 * 명령은 순차 실행한다. 겹침 변형(`overlap`)만 입금·출금 트랜잭션을 gate로 붙잡아 Promise 대기 중에
 * 다른 명령을 끼우며, 끼운 은행 작업은 동기 거부(`BankOperationInProgressError` 등)로 판정한다.
 * 각 은행 작업의 성공·실패는 모델(라이브 gold·은행 gold)로 미리 판정해 실제 결과와 대조한다.
 *
 * 재현성 한계: tick은 flush 발사 뒤 실제 write 완료를 기다리지 않으므로(macrotask 1회만 양보) 같은
 * seed·path로도 write와 다음 명령의 interleaving이 달라질 수 있다. 불변식은 interleaving과 무관해야 한다.
 *
 * 비-vacuity: 관측 카운터 10개는 카운터마다 경로를 확실히 밟는 지정 시나리오(`EXAMPLES`)를 fast-check
 * `examples`로 먼저 실행해 모든 seed에서 ≥ 1을 보장한다(무작위 표본 확률에 기대지 않는다). seed는
 * `resolvePropertySeed()`로 정해 `fc.assert`에 넘기고 비-vacuity 실패 메시지에
 * `<빠진 카운터, …> seed=<n>`으로 남긴다. 재현: `FC_SEED=<n> pnpm --filter server exec vitest run <file>`.
 */

/** 은행과 무관한 라이브 금화 변화(±) + 마킹 — 0 아래로는 내려가지 않게 실행 시점에 자른다. */
type LiveGoldCmd = { readonly kind: 'live'; readonly delta: number }
type TickCmd = { readonly kind: 'tick' }
type ReleaseCmd = { readonly kind: 'release' }
type ReenterCmd = { readonly kind: 'reenter' }
type BankOp = 'deposit' | 'withdraw'
/** 불확실 변형의 실제 결과 — 커밋 뒤 오류(`commit`) 또는 커밋 없이 오류(`abort`). */
type UncertainMode = 'commit' | 'abort'

/** 겹침 구간 안에서 끼우는 명령 — 은행 작업은 동기 거부되어야 한다. */
type InnerCmd =
  | LiveGoldCmd
  | TickCmd
  | ReleaseCmd
  | ReenterCmd
  | { readonly kind: 'innerBank'; readonly op: BankOp; readonly amount: number }

type Cmd =
  | LiveGoldCmd
  | TickCmd
  | ReleaseCmd
  | ReenterCmd
  | { readonly kind: 'bank'; readonly op: BankOp; readonly amount: number }
  /** 실패 유발 금액 — 실행 시점 잔액·상한을 기준으로 금액을 만든다(extra만큼 더 넘친다). */
  | {
      readonly kind: 'overflow'
      readonly target: 'liveBalance' | 'bankBalance' | 'bankCap'
      readonly extra: number
    }
  | {
      readonly kind: 'overlap'
      readonly op: BankOp
      readonly amount: number
      readonly inner: readonly InnerCmd[]
    }
  | {
      readonly kind: 'uncertain'
      readonly op: BankOp
      readonly amount: number
      readonly mode: UncertainMode
    }

const amountArb = intInRangeArb(1, 3000)
const bankOpArb = fc.constantFrom<BankOp>('deposit', 'withdraw')
const liveGoldCmdArb = intInRangeArb(-1500, 1500).map((delta): LiveGoldCmd => ({
  kind: 'live',
  delta,
}))
const tickCmdArb = fc.constant<TickCmd>({ kind: 'tick' })
const releaseCmdArb = fc.constant<ReleaseCmd>({ kind: 'release' })
const reenterCmdArb = fc.constant<ReenterCmd>({ kind: 'reenter' })

// release는 가중치를 높여 "fence 중 release"(보류 스냅샷이 기준 문서가 되는 경로)가 매 실행에 나오게 한다.
// 끼운 은행 작업은 금액을 작게 잡아 라이브 부족 동기 거부보다 진행 중 작업 거부에 닿게 한다.
const innerCmdArb: fc.Arbitrary<InnerCmd> = fc.oneof(
  { arbitrary: liveGoldCmdArb, weight: 2 },
  { arbitrary: tickCmdArb, weight: 1 },
  { arbitrary: releaseCmdArb, weight: 2 },
  { arbitrary: reenterCmdArb, weight: 1 },
  {
    arbitrary: fc.record({
      kind: fc.constant('innerBank' as const),
      op: bankOpArb,
      amount: intInRangeArb(1, 200),
    }),
    weight: 3,
  },
)

const cmdArb: fc.Arbitrary<Cmd> = fc.oneof(
  { arbitrary: liveGoldCmdArb, weight: 3 },
  { arbitrary: tickCmdArb, weight: 2 },
  {
    arbitrary: fc.record({ kind: fc.constant('bank' as const), op: bankOpArb, amount: amountArb }),
    weight: 5,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('overflow' as const),
      target: fc.constantFrom('liveBalance' as const, 'bankBalance' as const, 'bankCap' as const),
      extra: intInRangeArb(0, 50),
    }),
    weight: 3,
  },
  { arbitrary: releaseCmdArb, weight: 1 },
  { arbitrary: reenterCmdArb, weight: 1 },
  {
    arbitrary: fc.record({
      kind: fc.constant('overlap' as const),
      op: bankOpArb,
      amount: amountArb,
      inner: fc.array(innerCmdArb, { maxLength: 4 }),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('uncertain' as const),
      op: bankOpArb,
      amount: amountArb,
      mode: fc.constantFrom<UncertainMode>('commit', 'abort'),
    }),
    weight: 2,
  },
)

const scenarioArb = fc.record({
  // fast-check는 정수를 경계(0 근처)로 치우쳐 뽑는다 — 초기 금화가 0에 몰리면 입금이 라이브 부족 동기
  // 거부에만 머물러 상한 초과 경로가 표본에서 빠진다. 라이브 0 경계는 음수 변화 자르기로 닿는다.
  charGold: intInRangeArb(600, 5000),
  // 상한 근처 은행도 표본에 넣어 상한 초과 실패(BankCapExceededError) 경로가 나오게 한다. 상한까지 남은
  // 여유(≤ 500)를 작게 잡아 일반 입금 금액(1~3000)도 상한 판정에 닿고, 라이브 부족 동기 거부에 먼저
  // 걸리지 않게 한다.
  bankGold: fc.oneof(intInRangeArb(0, 5000), intInRangeArb(MAX_BANK_GOLD - 500, MAX_BANK_GOLD)),
  cmds: fc.array(cmdArb, { minLength: 1, maxLength: 12 }),
})

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never

/**
 * 비-vacuity 카운터마다 경로를 확실히 밟는 지정 시나리오 — `fc.assert`의 `examples`로 무작위 표본보다
 * 먼저 실행한다(이슈 #323: 무작위 30회만으로는 카운터가 확률적으로 0이 됐다). 값은 생성기 범위 안이다.
 */
const EXAMPLES: ReadonlyArray<[Scenario]> = [
  // 불확실 — uncertainCommit(입금 100 커밋 뒤 불확실 오류), uncertainAbort(출금 100 커밋 없이 불확실 오류).
  [
    {
      charGold: 1000,
      bankGold: 0,
      cmds: [
        { kind: 'uncertain', op: 'deposit', amount: 100, mode: 'commit' },
        { kind: 'uncertain', op: 'withdraw', amount: 100, mode: 'abort' },
      ],
    },
  ],
  // 성공·잔액 실패 — depositOk(입금 100), withdrawOk(출금 50), asyncInsufficient(출금 51 > 은행 50),
  // syncLiveInsufficient(입금 951 > 라이브 950).
  [
    {
      charGold: 1000,
      bankGold: 0,
      cmds: [
        { kind: 'bank', op: 'deposit', amount: 100 },
        { kind: 'bank', op: 'withdraw', amount: 50 },
        { kind: 'overflow', target: 'bankBalance', extra: 0 },
        { kind: 'overflow', target: 'liveBalance', extra: 0 },
      ],
    },
  ],
  // 상한 — capExceeded(상한까지 10 남은 은행에 입금 11).
  [
    {
      charGold: 1000,
      bankGold: MAX_BANK_GOLD - 10,
      cmds: [{ kind: 'overflow', target: 'bankCap', extra: 0 }],
    },
  ],
  // 겹침 — overlapWithInner(끼운 명령 2개), inProgress(은행 0이라 출금 10이 동기 가드를 지나 진행 중
  // 작업으로 거부), releaseDuringFence(innerBank는 라이브를 빼지 않으므로 release 시점에 라이브가 있다).
  [
    {
      charGold: 1000,
      bankGold: 0,
      cmds: [
        {
          kind: 'overlap',
          op: 'deposit',
          amount: 100,
          inner: [{ kind: 'innerBank', op: 'withdraw', amount: 10 }, { kind: 'release' }],
        },
      ],
    },
  ],
]

/** 드라이버가 커밋 결과를 모를 때 던지는 형태의 오류(`UnknownTransactionCommitResult` 라벨). */
function uncertainCommitError(): MongoError {
  const error = new MongoError('커밋 결과 불확실')
  error.addErrorLabel('UnknownTransactionCommitResult')
  return error
}

/** 오류 생성자 — 예상 결과 판정에 쓴다. */
type ErrorClass = new (...args: never[]) => Error

/** 은행 작업의 예상 결과 — 동기 throw, Promise reject, 성공 중 하나. */
type Expected =
  | { readonly phase: 'sync'; readonly error: ErrorClass }
  | { readonly phase: 'async'; readonly error: ErrorClass }
  | { readonly phase: 'ok' }

/** 한 번의 `fc.assert` 전체에서 센 관측 카운터 — 비-vacuity 단언용. */
// interface에는 색인 서명이 없어 `expectAllSeen`의 Record 인자로 넘길 수 없으므로 type으로 둔다.
type Stats = {
  depositOk: number
  withdrawOk: number
  /** 입금 상한 초과 — 트랜잭션 abort(reject). */
  capExceeded: number
  /** 출금 은행 잔액 부족 — 트랜잭션 abort(reject). */
  asyncInsufficient: number
  /** 입금 라이브 금화 부족 — 동기 거부. */
  syncLiveInsufficient: number
  /** 겹침 중 끼운 은행 작업의 동기 거부(`BankOperationInProgressError`). */
  inProgress: number
  /** fence가 열린 채 끼운 명령이 1개 이상 실행된 겹침. */
  overlapWithInner: number
  /** fence 중 라이브 세션 release. */
  releaseDuringFence: number
  /** 실제 커밋 뒤 불확실 오류 → 재조회로 커밋 판정. */
  uncertainCommit: number
  /** 커밋 없이 불확실 오류 → 재조회로 abort 판정. */
  uncertainAbort: number
}

function newStats(): Stats {
  return {
    depositOk: 0,
    withdrawOk: 0,
    capExceeded: 0,
    asyncInsufficient: 0,
    syncLiveInsufficient: 0,
    inProgress: 0,
    overlapWithInner: 0,
    releaseDuringFence: 0,
    uncertainCommit: 0,
    uncertainAbort: 0,
  }
}

describe('BankGoldCoordinator 금화 보존 property (real replset)', () => {
  let harness: MongoTestDb
  let db: Db
  let repos: BankCoordinatorRepos

  beforeAll(async () => {
    harness = await createMongoTestDb('muhan_bank_coord_property_test')
    db = harness.db
    repos = await initBankCoordinatorRepos(harness)
  }, 60_000)

  afterAll(async () => {
    await harness.cleanup()
  })

  /** 트랜잭션 gate — 겹침 변형이 다음 트랜잭션 1건을 진입 직후 붙잡는다. */
  interface TxGate {
    /** 설정하면 다음 트랜잭션 1건이 진입 신호를 낸 뒤 해제될 때까지 실제 서비스를 부르지 않는다. */
    hold: { readonly entered: () => void; readonly released: Promise<void> } | undefined
    /** 만든 gate의 해제 함수 — run 정리 시 모두 열어 shutdown이 gate에 걸려 멈추지 않게 한다. */
    readonly releasers: Array<() => void>
    /** 설정하면 다음 트랜잭션 1건이 그 모드로 커밋 결과 불확실 오류를 낸다(진입 시 소비). */
    uncertain: UncertainMode | undefined
  }

  /** 한 run의 하네스 — 엔진·레지스트리·진입 코어·조정기를 새로 조립한다. */
  interface Run {
    readonly clock: FakeClock
    readonly engine: SaveEngine
    readonly registry: LiveCharacterRegistry
    readonly entry: LiveCharacterEntry
    readonly coordinator: BankGoldCoordinator
    readonly markCharacterDirty: MarkCharacterDirty
    readonly gate: TxGate
    readonly stats: Stats
    /** 시작한 은행 작업·hydrate Promise — 단언 실패로 빠져나와도 정리 단계가 모두 정착시킨 뒤 shutdown한다. */
    readonly inFlight: Array<Promise<unknown>>
    /** 모델 — 기대 캐릭터 gold(라이브 또는 보류)와 은행 gold. */
    charModel: number
    bankModel: number
    /** 은행과 무관한 금화 변화의 합. */
    nonBankDelta: number
  }

  function makeRun(charGold: number, bankGold: number, stats: Stats): Run {
    const clock = new FakeClock()
    const engine = startBankCoordinatorEngine(repos, clock)
    const registry = createLiveCharacterRegistry()
    // 방 하나로 모든 방 번호를 해석한다 — place·release의 점유 집합이 같은 Set을 쓴다.
    const room = makeRoom()
    const entry = createLiveCharacterEntry({
      characterRepo: repos.charRepo,
      liveRegistry: registry,
      resolveRoom: () => room,
      onRoomEntered: () => undefined,
      onRoomLeft: () => undefined,
      broadcastJoin: () => undefined,
      broadcastLeave: () => undefined,
      peekPendingCharacter: (id) => engine.peekPending('characters', id),
      peekPendingObjects: () => engine.peekPendingObjects(),
      whenUnfenced: (id) => engine.whenUnfenced('characters', id),
      now: () => 0,
      shiftTimers: (character) => character,
      logger: { warn: vi.fn(), error: vi.fn() },
    })
    const gate: TxGate = { hold: undefined, releasers: [], uncertain: undefined }
    type TxFn = BankTransactionService['deposit']
    const gated =
      (fn: TxFn): TxFn =>
      async (...args) => {
        const hold = gate.hold
        if (hold !== undefined) {
          gate.hold = undefined
          hold.entered()
          await hold.released
        }
        const mode = gate.uncertain
        gate.uncertain = undefined
        if (mode === 'abort') throw uncertainCommitError()
        const result = await fn(...args)
        if (mode === 'commit') throw uncertainCommitError()
        return result
      }
    return {
      clock,
      engine,
      registry,
      entry,
      coordinator: makeBankGoldCoordinator({
        engine,
        registry,
        transactions: {
          deposit: gated((...args) => repos.service.deposit(...args)),
          withdraw: gated((...args) => repos.service.withdraw(...args)),
          readBankGold: (id) => repos.service.readBankGold(id),
        },
      }),
      markCharacterDirty: createMarkCharacterDirty(rawMarkDirty(engine)),
      gate,
      stats,
      inFlight: [],
      charModel: charGold,
      bankModel: bankGold,
      nonBankDelta: 0,
    }
  }

  /** Promise를 정리 목록에 올린다 — 처리기를 즉시 붙여 미대기 reject가 unhandled로 새지 않게 한다. */
  function track<T>(run: Run, promise: Promise<T>): Promise<T> {
    run.inFlight.push(
      promise.then(
        () => undefined,
        () => undefined,
      ),
    )
    return promise
  }

  /** 현재 모델로 은행 작업 결과를 판정한다(조정기의 동기 가드 순서와 트랜잭션 가드를 따른다). */
  function predict(run: Run, op: BankOp, amount: number): Expected {
    const live = run.registry.get(CHAR_ID)
    if (live === undefined) return { phase: 'sync', error: CharacterNotLiveError }
    if (op === 'deposit') {
      if (live.character.gold < amount) return { phase: 'sync', error: InsufficientFundsError }
      if (run.bankModel + amount > MAX_BANK_GOLD) {
        return { phase: 'async', error: BankCapExceededError }
      }
      return { phase: 'ok' }
    }
    if (run.bankModel < amount) return { phase: 'async', error: InsufficientFundsError }
    return { phase: 'ok' }
  }

  /** 실패 결과를 종류별로 센다. */
  function countFailure(run: Run, expected: Expected): void {
    if (expected.phase === 'ok') return
    if (expected.error === BankCapExceededError) run.stats.capExceeded++
    else if (expected.error === InsufficientFundsError) {
      if (expected.phase === 'async') run.stats.asyncInsufficient++
      else run.stats.syncLiveInsufficient++
    }
  }

  function callBankOp(run: Run, op: BankOp, amount: number): Promise<BankGoldResult> {
    return op === 'deposit'
      ? run.coordinator.deposit(CHAR_ID, BANK_ID, amount)
      : run.coordinator.withdraw(CHAR_ID, BANK_ID, amount)
  }

  /** 동기 구간을 실행하고 예상과 대조한다. 동기 throw면 undefined, 아니면 Promise를 돌려준다. */
  function startBankOp(
    run: Run,
    op: BankOp,
    amount: number,
    expected: Expected,
  ): Promise<BankGoldResult> | undefined {
    let promise: Promise<BankGoldResult>
    try {
      promise = track(run, callBankOp(run, op, amount))
    } catch (error) {
      expect(expected.phase).toBe('sync')
      if (expected.phase === 'sync') expect(error).toBeInstanceOf(expected.error)
      countFailure(run, expected)
      return undefined
    }
    expect(expected.phase).not.toBe('sync')
    // 입금 예약 차감 — 동기 구간이 끝난 시점의 라이브 금화에 이미 반영됐다.
    if (op === 'deposit') run.charModel -= amount
    return promise
  }

  /** Promise 결과를 예상과 대조하고 모델을 커밋·abort 반영에 맞춰 갱신한다. */
  async function settleBankOp(
    run: Run,
    op: BankOp,
    amount: number,
    expected: Expected,
    promise: Promise<BankGoldResult>,
  ): Promise<void> {
    if (expected.phase === 'async') {
      await expect(promise).rejects.toBeInstanceOf(expected.error)
      // 입금 abort는 기준 문서에 환불한다. 출금 abort는 아무것도 바꾸지 않는다.
      if (op === 'deposit') run.charModel += amount
      countFailure(run, expected)
      return
    }
    const { bankGold } = await promise
    if (op === 'deposit') {
      run.bankModel += amount
      run.stats.depositOk++
    } else {
      run.bankModel -= amount
      run.charModel += amount
      run.stats.withdrawOk++
    }
    // 돌려준 은행 잔고는 커밋 뒤 모델 잔고다(불확실 커밋 판정이면 재조회 관측값).
    expect(bankGold).toBe(run.bankModel)
  }

  async function runBankOp(run: Run, op: BankOp, amount: number): Promise<void> {
    const expected = predict(run, op, amount)
    const promise = startBankOp(run, op, amount, expected)
    if (promise !== undefined) await settleBankOp(run, op, amount, expected, promise)
  }

  /** 라이브 금화 변화 + 세션 마킹. 라이브가 없으면(release 뒤) 아무것도 하지 않는다. */
  function applyLiveGold(run: Run, delta: number): void {
    const live = run.registry.get(CHAR_ID)
    if (live === undefined) return
    const effective = Math.max(delta, -live.character.gold)
    const character: Character = { ...live.character, gold: live.character.gold + effective }
    run.registry.register({ ...live, character })
    run.markCharacterDirty(CHAR_ID, character)
    run.charModel += effective
    run.nonBankDelta += effective
  }

  /** 세션 release 모사 — 라이브 객체로 종료 마킹한 뒤 진입 코어 release로 라이브를 뺀다. */
  function releaseSession(run: Run): void {
    const live = run.registry.get(CHAR_ID)
    if (live === undefined) return
    run.markCharacterDirty(CHAR_ID, live.character)
    run.entry.release(CHAR_ID)
  }

  function placeReentered(run: Run, live: LiveCharacter): void {
    expect(live.character.gold).toBe(run.charModel)
    run.entry.place(live)
  }

  async function tick(run: Run): Promise<void> {
    run.clock.tick()
    await barrier()
  }

  /** 겹침 변형 — 트랜잭션을 gate로 붙잡고 그 사이 끼운 명령을 실행한 뒤 해제한다. */
  async function runOverlap(run: Run, cmd: Extract<Cmd, { kind: 'overlap' }>): Promise<void> {
    let entered!: () => void
    const enteredPromise = new Promise<void>((resolve) => {
      entered = resolve
    })
    let release!: () => void
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    run.gate.releasers.push(release)
    run.gate.hold = { entered, released }
    const expected = predict(run, cmd.op, cmd.amount)
    const promise = startBankOp(run, cmd.op, cmd.amount, expected)
    if (promise === undefined) {
      // 동기 거부 — 겹침이 성립하지 않으므로 끼울 명령은 평소처럼 순차 실행한다.
      run.gate.hold = undefined
      for (const inner of cmd.inner) await runInnerSequential(run, inner)
      return
    }
    if (cmd.inner.length > 0) run.stats.overlapWithInner++
    let hydrating: Promise<LiveCharacter> | undefined
    try {
      // fence가 열리고 트랜잭션 진입까지 왔다 — 이제부터 fence가 확실히 열려 있다.
      await enteredPromise
      for (const inner of cmd.inner) {
        if (inner.kind === 'innerBank') {
          // 끼운 은행 작업 — 동기 가드(라이브 없음·라이브 부족)가 먼저고, 통과하면 진행 중 작업으로 거부된다.
          const guard = predict(run, inner.op, inner.amount)
          const error = guard.phase === 'sync' ? guard.error : BankOperationInProgressError
          expect(() => callBankOp(run, inner.op, inner.amount)).toThrow(error)
          if (error === BankOperationInProgressError) run.stats.inProgress++
        } else if (inner.kind === 'reenter') {
          // 라이브가 없을 때만 재진입한다 — hydrate는 fence 해제까지 기다리므로 해제 뒤에 place한다.
          if (run.registry.get(CHAR_ID) === undefined && hydrating === undefined) {
            hydrating = track(run, run.entry.hydrate(CHAR_ID))
          }
        } else {
          if (inner.kind === 'release' && run.registry.get(CHAR_ID) !== undefined) {
            run.stats.releaseDuringFence++
          }
          await runCmd(run, inner)
        }
      }
    } finally {
      release()
    }
    await settleBankOp(run, cmd.op, cmd.amount, expected, promise)
    if (hydrating !== undefined) placeReentered(run, await hydrating)
  }

  /**
   * 불확실 변형 — 트랜잭션 래퍼가 커밋 결과 불확실 오류를 내게 한다. 커밋 모드에서 실제 트랜잭션이
   * 성공하면 조정기는 재조회로 커밋을 판정해 성공으로 끝나고, abort 모드면 재조회로 abort를 판정해
   * 원래 오류(MongoError)로 reject한다. 실제 트랜잭션이 실패하는 경우(상한·잔액)는 그 오류가 그대로다.
   */
  async function runUncertain(run: Run, cmd: Extract<Cmd, { kind: 'uncertain' }>): Promise<void> {
    const base = predict(run, cmd.op, cmd.amount)
    const expected: Expected =
      cmd.mode === 'abort' && base.phase !== 'sync' ? { phase: 'async', error: MongoError } : base
    run.gate.uncertain = cmd.mode
    try {
      const promise = startBankOp(run, cmd.op, cmd.amount, expected)
      if (promise === undefined) return
      await settleBankOp(run, cmd.op, cmd.amount, expected, promise)
      if (cmd.mode === 'abort') run.stats.uncertainAbort++
      else if (base.phase === 'ok') run.stats.uncertainCommit++
    } finally {
      run.gate.uncertain = undefined
    }
  }

  async function runInnerSequential(run: Run, inner: InnerCmd): Promise<void> {
    if (inner.kind === 'innerBank') await runBankOp(run, inner.op, inner.amount)
    else await runCmd(run, inner)
  }

  async function runCmd(run: Run, cmd: Cmd): Promise<void> {
    switch (cmd.kind) {
      case 'live':
        applyLiveGold(run, cmd.delta)
        return
      case 'tick':
        await tick(run)
        return
      case 'release':
        releaseSession(run)
        return
      case 'reenter': {
        if (run.registry.get(CHAR_ID) !== undefined) return
        placeReentered(run, await track(run, run.entry.hydrate(CHAR_ID)))
        return
      }
      case 'bank':
        await runBankOp(run, cmd.op, cmd.amount)
        return
      case 'overflow': {
        const liveGold = run.registry.get(CHAR_ID)?.character.gold ?? 0
        if (cmd.target === 'liveBalance') {
          await runBankOp(run, 'deposit', liveGold + 1 + cmd.extra)
        } else if (cmd.target === 'bankBalance') {
          await runBankOp(run, 'withdraw', run.bankModel + 1 + cmd.extra)
        } else {
          await runBankOp(run, 'deposit', MAX_BANK_GOLD - run.bankModel + 1 + cmd.extra)
        }
        return
      }
      case 'overlap':
        await runOverlap(run, cmd)
        return
      case 'uncertain':
        await runUncertain(run, cmd)
        return
    }
  }

  /** shutdown 전 관측 가능한 캐릭터 gold — 라이브, 없으면 보류 스냅샷, 둘 다 없으면 undefined. */
  function observedCharacterGold(run: Run): number | undefined {
    const live = run.registry.get(CHAR_ID)
    if (live !== undefined) return live.character.gold
    const pending = run.engine.peekPending('characters', CHAR_ID) as { gold?: unknown } | undefined
    return typeof pending?.gold === 'number' ? pending.gold : undefined
  }

  it('무작위 명령열 뒤 DB 캐릭터 = 최종 라이브, (캐릭터+은행) 합 보존, 은행 gold ∈ [0, MAX_BANK_GOLD]', async () => {
    const stats = newStats()
    const seed = resolvePropertySeed()
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ charGold, bankGold, cmds }) => {
        await clearBankCoordinatorCollections(db)
        const run = makeRun(charGold, bankGold, stats)
        let shutDown = false
        try {
          const stored = await seedBankCoordinatorDocs(db, { charGold, bankGold })
          run.entry.place({ character: { ...stored }, inventory: [] })
          for (const cmd of cmds) await runCmd(run, cmd)

          // 라이브 또는 보류 스냅샷이 있으면 그 gold가 모델과 같다(release 뒤 flush됐으면 관측 대상이 없다).
          const observed = observedCharacterGold(run)
          if (observed !== undefined) expect(observed).toBe(run.charModel)
          shutDown = true
          await run.engine.shutdown()

          const after = await readBankCoordinatorDb(db)
          // 불변식 1 — DB 캐릭터 gold = 최종 라이브(또는 마지막 보류) gold = 모델.
          expect(after.char.gold).toBe(run.charModel)
          // 불변식 2 — 은행 거래는 금화를 옮길 뿐 만들거나 없애지 않는다.
          expect(after.char.gold + after.bank.gold).toBe(charGold + bankGold + run.nonBankDelta)
          // 불변식 3 — 은행 gold 범위.
          expect(after.bank.gold).toBeGreaterThanOrEqual(0)
          expect(after.bank.gold).toBeLessThanOrEqual(MAX_BANK_GOLD)
          expect(after.bank.gold).toBe(run.bankModel)
        } finally {
          // 단언 실패로 빠져나와도 붙잡힌 트랜잭션을 풀고, 시작한 작업을 모두 정착시킨 뒤 엔진을 내려
          // 다음 run을 오염시키지 않는다.
          run.gate.hold = undefined
          for (const open of run.gate.releasers) open()
          await Promise.allSettled(run.inFlight)
          if (!shutDown) await run.engine.shutdown().catch(() => undefined)
        }
      }),
      // examples는 numRuns 안에서 먼저 소비 — 무작위 30회 유지(docs/specs/property-testing.md "CI 비-vacuity 카운터").
      { numRuns: 30 + EXAMPLES.length, seed, examples: [...EXAMPLES] },
    )

    // 비-vacuity — 성공 거래, 종류별 실패, 겹침·불확실 경로가 이번 실행에서 실제로 나왔다. 메시지에
    // 빠진 카운터 이름 전부와 seed를 남겨 `FC_SEED`로 재현할 수 있게 한다.
    expectAllSeen(stats, seed)
  }, 120_000)
})
