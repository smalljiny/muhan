import type { Character } from 'shared'
import { FenceAlreadyOpenError, type FenceHandle, type FenceKey } from '../save/keyFence.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type {
  MarkCharacterDirty,
  RebaseCharacterSnapshotGold,
  RebaseLogger,
} from '../world/markCharacterDirty.js'
import {
  assertDocumentId,
  assertPositiveIntAmount,
  InsufficientFundsError,
  type BankTransactionService,
} from './bankTransactionService.js'

/**
 * 은행 금화 조정기 — 은행 트랜잭션과 캐릭터 write-behind를 한 흐름으로 묶는다
 * (bank-write-behind-coordination 스펙 §3.3·§3.4).
 *
 * ## 흐름
 * - 입금: 동기(라이브 판정 → `openFence` 동기 구간 → 라이브 금화 예약 차감, D6·D17) → open 대기 →
 *   트랜잭션(공급 = 콜백 시점 기준 문서 gold) → 커밋이면 기준 문서 재마킹 / abort면 `+amt` 환불 →
 *   같은 동기 블록에서 `release()`(D9).
 * - 출금: 동기(가드 → `openFence`, 라이브 금화 불변) → open 대기 → 트랜잭션(공급 = 기준 문서 gold +
 *   amt) → 커밋이면 `+amt` 반영 / abort면 라이브 재마킹 → 같은 동기 블록에서 `release()`.
 *   abort 재마킹은 금화를 바꾸지 않는다 — `openFence`가 통지 없이 취소한 큐 pending 스냅샷을 라이브로
 *   다시 저장 경로에 올린다(registry가 비어 있으면 그 내용이 어디에도 남지 않는다).
 *
 * ## 동기 throw와 Promise
 * 메서드는 `async`가 아니다. 첫 await 전 실패(금액·id 가드, 라이브 없음, 라이브 금화 부족,
 * 진행 중 작업 `BankOperationInProgressError`(D11), shutdown 뒤 `SaveEngineShuttingDownError`)는
 * 동기로 던진다 — 이때는 아무것도 바뀌지 않았다. 이후 실패는 돌려준 Promise의 reject로 알린다(D16).
 *
 * ## 기준 문서(§3.4)
 * 객체 참조를 잡아 두지 않고 판정·공급·반영 시점마다 `resolveBase`로 다시 고른다. fence 중 세션이
 * release되면 라이브가 사라지고 release 마킹(보류 스냅샷)이 기준 문서가 된다.
 *
 * ## 커밋 결과 불확실 판정(bank-command-wiring D9)
 * open 대기 뒤 트랜잭션 전에 fence 안에서 은행 잔고 `before`를 읽어 둔다(읽기 실패는 abort 반영).
 * `withTransaction`이 `UnknownTransactionCommitResult` 라벨 오류를 던지면 실제로는 커밋됐을 수 있으므로
 * 바로 abort로 반영하지 않고, **fence가 열린 채로** 잔고를 최대 3회(대기 50·100·200ms) 다시 읽는다.
 * 은행 계좌는 이 트랜잭션이 유일한 writer이고 fence가 같은 계좌의 다른 작업을 막으므로 관측값은
 * `before`(abort) 또는 `before ± amt`(커밋)다. `before ± amt`를 읽으면 커밋 반영 후 관측 잔고를 돌려준다.
 * `before`를 읽으면 majority 반영이 늦을 수 있어 남은 재조회를 계속하고, 마지막 재조회가 `before`면 abort
 * 반영 후 원래 오류로 reject한다. 둘 다 아닌 값이거나 마지막 재조회가 실패하면(앞에서 `before`를 읽었더라도)
 * abort로 반영하고
 * `logger.error`(캐릭터·계좌·방향·amt·before·관측값)를 남긴 뒤 `BankCommitUnknownError`로 reject한다
 * — 이때는 캐릭터·은행 금화 합이 amt만큼 어긋났을 수 있어 운영 대사가 필요하다.
 *
 * 라벨 없는 오류는 재조회 없이 abort로 반영한다. 트랜잭션 서비스가 커밋 뒤에 던질 수 있는 방어 분기
 * (`committedBankGold` — 드라이버 계약 위반으로 은행 잔고가 비어 있음)도 라벨이 없어 abort로 반영되므로,
 * 그 분기가 실제로 나면 커밋된 이동을 되돌려 반영(입금 환불·출금 무반영)하게 된다(입금이면 금화 복제).
 * 드라이버 계약상 일어나지 않는 경로라 판정 대상에 넣지 않는다.
 *
 * 이 모듈은 프로덕션 인스턴스를 만들지 않는다(D14) — 조립은 은행 명령을 붙이는 쪽이 맡는다.
 */

/**
 * 커밋 결과 불확실 오류를 잔고 재조회로도 판정하지 못했을 때 던진다(D9). abort로 반영한 뒤이며,
 * 호출자는 사용자에게 내부 오류로 알린다. 원래 드라이버 오류는 `cause`에 담는다.
 */
export class BankCommitUnknownError extends Error {
  constructor(characterId: string, bankAccountId: string, cause: unknown) {
    super(
      `은행 트랜잭션 커밋 결과를 판정하지 못했습니다: characters/${characterId}, bankAccounts/${bankAccountId}`,
      { cause },
    )
    this.name = 'BankCommitUnknownError'
  }
}

/** 같은 캐릭터에 은행 작업이 이미 진행 중일 때 던진다(D11 — fence 집합이 진행 여부의 단일 출처). */
export class BankOperationInProgressError extends Error {
  constructor(characterId: string) {
    super(`이미 진행 중인 은행 작업이 있습니다: characters/${characterId}`)
    this.name = 'BankOperationInProgressError'
  }
}

/** 은행 작업 대상 캐릭터의 라이브 엔트리가 없을 때 던진다(라이브가 캐릭터 금화의 판정 기준, D5). */
export class CharacterNotLiveError extends Error {
  constructor(characterId: string) {
    super(`라이브 캐릭터가 없습니다: characters/${characterId}`)
    this.name = 'CharacterNotLiveError'
  }
}

/** 조정기 의존성 — 전부 주입한다(전역 싱글턴 미조회). */
export interface BankGoldCoordinatorDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  /** `SaveEngine.openFence` — 실패는 동기 throw, 성공이면 키가 등록된 채 비동기 구간 Promise. */
  readonly fence: { openFence(keys: readonly FenceKey[]): Promise<FenceHandle> }
  /** `peekPending('characters', id)` — 검증 전 보류 스냅샷. */
  readonly peekPendingCharacter: (id: string) => unknown
  readonly markCharacterDirty: MarkCharacterDirty
  readonly rebaseCharacterSnapshotGold: RebaseCharacterSnapshotGold
  /** 트랜잭션 서비스의 입출금과 커밋 결과 판정용 잔고 조회. */
  readonly transactions: Pick<BankTransactionService, 'deposit' | 'withdraw' | 'readBankGold'>
  /** 보류 스냅샷 반영 실패·커밋 결과 판정 불가 때 error를 남긴다(console 금지). */
  readonly logger: RebaseLogger
  /** 커밋 결과 재조회 사이 대기(테스트 seam). 기본은 `setTimeout` 기반. */
  readonly wait?: (ms: number) => Promise<void>
}

/** 입출금 결과 — 커밋 뒤 은행 잔고. */
export interface BankGoldResult {
  readonly bankGold: number
}

/** 드라이버가 커밋 결과를 모를 때 붙이는 오류 라벨. */
const UNKNOWN_COMMIT_LABEL = 'UnknownTransactionCommitResult'

/** 커밋 결과 재조회 대기(ms) — 길이가 곧 최대 재조회 횟수다. */
const RECHECK_DELAYS_MS: readonly number[] = [50, 100, 200]

const defaultWait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** 오류가 `UnknownTransactionCommitResult` 라벨을 가졌는지(드라이버 `hasErrorLabel`). */
function isCommitResultUnknown(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const hasErrorLabel = (error as { hasErrorLabel?: unknown }).hasErrorLabel
  return (
    typeof hasErrorLabel === 'function' &&
    (hasErrorLabel as (label: string) => unknown).call(error, UNKNOWN_COMMIT_LABEL) === true
  )
}

/** runFenced가 판정·로그에 쓰는 작업 정보. */
interface FencedOp {
  readonly characterId: string
  readonly bankAccountId: string
  readonly direction: 'deposit' | 'withdraw'
  readonly amount: number
  readonly transact: () => Promise<BankGoldResult>
  readonly onCommit: () => void
  readonly onAbort: () => void
}

/** 한 시점의 기준 문서(§3.4 표의 세 행). */
type Base =
  | { readonly kind: 'live'; readonly live: LiveCharacter }
  | { readonly kind: 'pending'; readonly pending: unknown; readonly gold: number | undefined }
  | { readonly kind: 'none' }

/** 보류 스냅샷의 gold를 읽는다. 숫자가 아니면 undefined(검증은 rebase 헬퍼·트랜잭션 가드가 맡는다). */
function readSnapshotGold(pending: unknown): number | undefined {
  if (typeof pending !== 'object' || pending === null) return undefined
  const gold = (pending as { gold?: unknown }).gold
  return typeof gold === 'number' ? gold : undefined
}

export class BankGoldCoordinator {
  constructor(private readonly deps: BankGoldCoordinatorDeps) {}

  /** 입금(캐릭터 → 은행). 첫 await 전 실패는 동기 throw, 이후는 reject. */
  deposit(characterId: string, bankAccountId: string, amount: number): Promise<BankGoldResult> {
    const live = this.assertPreconditions(characterId, bankAccountId, amount)
    // (a) 라이브 판정 — DB를 보지 않는다(H2). (a)~(c)는 한 동기 블록이라 판정이 예약까지 유효하다.
    if (live.character.gold < amount) {
      throw new InsufficientFundsError('characters', characterId, amount)
    }
    // (b) fence 동기 등록 — throw면 아직 아무것도 바꾸지 않았다.
    const opened = this.openFence(characterId, bankAccountId)
    // (c) 예약 — fence 등록 뒤라 "예약은 됐는데 fence가 없는" 상태가 없다(D17). 마킹은 하지 않는다 —
    // 커밋이면 해제 직전 재마킹이, abort면 환불 재마킹이 영속을 맡는다.
    this.registerLiveGold(live, -amount)
    return this.runFenced(opened, {
      characterId,
      bankAccountId,
      direction: 'deposit',
      amount,
      transact: () =>
        this.deps.transactions.deposit(characterId, bankAccountId, amount, () =>
          this.requireBaseGold(characterId),
        ),
      onCommit: () => this.remarkLiveBase(characterId),
      onAbort: () => this.applyToBase(characterId, amount, 'deposit-refund'),
    })
  }

  /** 출금(은행 → 캐릭터). 첫 await 전 실패는 동기 throw, 이후는 reject. */
  withdraw(characterId: string, bankAccountId: string, amount: number): Promise<BankGoldResult> {
    this.assertPreconditions(characterId, bankAccountId, amount)
    // 라이브 금화는 커밋 전까지 바꾸지 않는다 — 커밋 전 크레딧을 쓰게 두지 않는다(D6).
    const opened = this.openFence(characterId, bankAccountId)
    return this.runFenced(opened, {
      characterId,
      bankAccountId,
      direction: 'withdraw',
      amount,
      transact: () =>
        this.deps.transactions.withdraw(
          characterId,
          bankAccountId,
          amount,
          () => this.requireBaseGold(characterId) + amount,
        ),
      onCommit: () => this.applyToBase(characterId, amount, 'withdraw-credit'),
      onAbort: () => this.remarkLiveBase(characterId),
    })
  }

  /**
   * 비동기 구간 공통 골격 — open 대기 → 잔고 `before` 조회 → 트랜잭션 → (불확실이면 재조회 판정) →
   * 커밋/abort 반영 → `release()`. 반영과 release는 같은 동기 블록에서 일어난다(#43 D9): 마지막 await가
   * 끝난 뒤 반영 함수가 돌고, 이어서 finally가 await 없이 release한다. 재조회 동안에는 fence가 열려 있다.
   * `try/finally`로 예상 밖 예외에도 abort 반영과 release를 보장한다.
   */
  private async runFenced(opened: Promise<FenceHandle>, op: FencedOp): Promise<BankGoldResult> {
    let handle: FenceHandle | undefined
    let committed = false
    try {
      handle = await opened
      const before = await this.deps.transactions.readBankGold(op.bankAccountId)
      let result: BankGoldResult
      try {
        result = await op.transact()
      } catch (error) {
        // 라벨 없는 오류(커밋 뒤 방어 분기 포함 — 머리말 참고)는 그대로 abort로 반영한다.
        if (!isCommitResultUnknown(error)) throw error
        result = await this.resolveUnknownCommit(op, before, error)
      }
      committed = true
      op.onCommit()
      return result
    } catch (error) {
      if (!committed) op.onAbort()
      throw error
    } finally {
      handle?.release()
    }
  }

  /**
   * 커밋 결과 불확실 판정(D9) — 잔고를 다시 읽어 `before ± amt`면 커밋(관측 잔고 반환), 마지막 재조회가
   * `before`면 원래 오류를 다시 던져 abort로 반영하게 한다. 둘 다 아닌 값이거나 마지막 재조회가 실패하면(앞에서
   * `before`를 읽었더라도) error 로그를 남기고
   * `BankCommitUnknownError`를 던진다(호출 쪽이 abort로 반영).
   */
  private async resolveUnknownCommit(
    op: FencedOp,
    before: number,
    error: unknown,
  ): Promise<BankGoldResult> {
    const afterCommit = op.direction === 'deposit' ? before + op.amount : before - op.amount
    const observed = await this.recheckBankGold(op.bankAccountId, before)
    if (observed === afterCommit) return { bankGold: observed }
    if (observed === before) throw error
    this.deps.logger.error(
      {
        characterId: op.characterId,
        bankAccountId: op.bankAccountId,
        direction: op.direction,
        amount: op.amount,
        before,
        observed,
      },
      'BankGoldCoordinator: 커밋 결과를 판정하지 못해 abort로 반영한다 — 금화 대사가 필요하다',
    )
    throw new BankCommitUnknownError(op.characterId, op.bankAccountId, error)
  }

  /**
   * 대기 후 잔고 재조회를 최대 `RECHECK_DELAYS_MS` 길이만큼 시도한다. `before`와 다른 값을 읽으면 바로
   * 돌려준다. `before`를 읽으면 커밋이 아직 majority에 보이지 않을 수 있으므로 남은 재조회를 계속하고,
   * 마지막 재조회가 `before`를 읽었을 때만 `before`를 돌려준다. 마지막 재조회가 실패하면(앞에서 `before`를
   * 읽었더라도 그 관측은 최신이 아니므로) null이다.
   */
  private async recheckBankGold(bankAccountId: string, before: number): Promise<number | null> {
    const wait = this.deps.wait ?? defaultWait
    let observed: number | null = null
    for (const ms of RECHECK_DELAYS_MS) {
      await wait(ms)
      try {
        observed = await this.deps.transactions.readBankGold(bankAccountId)
      } catch {
        // 앞 관측은 버리고 다음 대기 뒤 다시 읽는다 — 마지막 시도가 실패하면 판정 불가로 넘긴다.
        observed = null
        continue
      }
      if (observed !== before) return observed
    }
    return observed
  }

  /** 동기 공통 가드 — 금액·id 형태와 라이브 엔트리 존재. */
  private assertPreconditions(
    characterId: string,
    bankAccountId: string,
    amount: number,
  ): LiveCharacter {
    assertPositiveIntAmount(amount)
    assertDocumentId(characterId, 'characterId')
    assertDocumentId(bankAccountId, 'bankAccountId')
    const live = this.deps.liveRegistry.get(characterId)
    if (live === undefined) throw new CharacterNotLiveError(characterId)
    return live
  }

  /** fence 동기 등록. 이미 열린 키는 진행 중 은행 작업으로 바꿔 알린다(D11). 다른 오류는 그대로. */
  private openFence(characterId: string, bankAccountId: string): Promise<FenceHandle> {
    try {
      return this.deps.fence.openFence([
        { collection: 'characters', id: characterId },
        { collection: 'bankAccounts', id: bankAccountId },
      ])
    } catch (error) {
      if (error instanceof FenceAlreadyOpenError) {
        throw new BankOperationInProgressError(characterId)
      }
      throw error
    }
  }

  /** 그 시점의 기준 문서를 고른다 — 참조를 보관하지 않고 시점마다 다시 부른다(§3.4). */
  private resolveBase(characterId: string): Base {
    const live = this.deps.liveRegistry.get(characterId)
    if (live !== undefined) return { kind: 'live', live }
    const pending = this.deps.peekPendingCharacter(characterId)
    if (pending !== undefined) return { kind: 'pending', pending, gold: readSnapshotGold(pending) }
    return { kind: 'none' }
  }

  /** 공급 시점의 기준 문서 gold. 기준 문서가 없거나 gold를 읽을 수 없으면 throw → 트랜잭션 abort. */
  private requireBaseGold(characterId: string): number {
    const base = this.resolveBase(characterId)
    if (base.kind === 'live') return base.live.character.gold
    if (base.kind === 'pending' && base.gold !== undefined) return base.gold
    const reason =
      base.kind === 'pending'
        ? '보류 스냅샷의 gold를 읽을 수 없습니다'
        : '기준 캐릭터 문서가 없습니다'
    throw new Error(`은행 트랜잭션 공급 시점에 ${reason}: characters/${characterId}`)
  }

  /** 라이브 금화를 delta만큼 바꾼 새 문서로 교체한다(상점의 불변 교체 형태). */
  private registerLiveGold(live: LiveCharacter, delta: number): Character {
    const character: Character = { ...live.character, gold: live.character.gold + delta }
    this.deps.liveRegistry.register({ ...live, character })
    return character
  }

  /**
   * 입금 커밋·출금 abort 반영 — 라이브 기준 문서를 그대로 재마킹한다. 보류 스냅샷은 이미 그 내용이
   * registry에 있으므로 다시 마킹하지 않고, 기준 문서가 없으면 DB가 이미 트랜잭션 값이다(§3.3·§3.4).
   */
  private remarkLiveBase(characterId: string): void {
    const live = this.deps.liveRegistry.get(characterId)
    if (live !== undefined) this.deps.markCharacterDirty(characterId, live.character)
  }

  /**
   * 반영 시점의 기준 문서 gold에 delta를 더해 재마킹한다(입금 환불·출금 크레딧). 보류 스냅샷이면
   * gold만 바꿔 rebase한다. 기준 문서가 없으면 아무것도 하지 않는다(DB가 이미 트랜잭션 값이다).
   * 보류 스냅샷의 gold를 읽지 못했거나 rebase가 검증에 실패하면 스냅샷은 그대로 두고 error를 남긴다
   * — 반영하지 못한 금화(방향·amt)가 조용히 사라지지 않게 한다.
   */
  private applyToBase(
    characterId: string,
    delta: number,
    reason: 'deposit-refund' | 'withdraw-credit',
  ): void {
    const base = this.resolveBase(characterId)
    if (base.kind === 'live') {
      this.deps.markCharacterDirty(characterId, this.registerLiveGold(base.live, delta))
      return
    }
    if (base.kind !== 'pending') return
    const rebased =
      base.gold !== undefined &&
      this.deps.rebaseCharacterSnapshotGold(characterId, base.pending, base.gold + delta)
    if (!rebased) {
      this.deps.logger.error(
        { characterId, reason, delta },
        'BankGoldCoordinator: 보류 스냅샷에 금화를 반영하지 못했다 — 스냅샷은 그대로 둔다',
      )
    }
  }
}
