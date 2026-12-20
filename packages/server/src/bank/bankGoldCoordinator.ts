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
 * ## 알려진 한계 — 커밋 결과 불확실
 * `withTransaction`이 `UnknownTransactionCommitResult` 재시도 상한을 넘겨 던진 오류는 실제로는
 * 커밋됐을 수 있다. 조정기는 이를 다른 오류와 같이 abort로 반영하므로(입금 환불·출금 무반영) 그때는
 * 캐릭터·은행 금화 합이 amt만큼 어긋날 수 있다. 은행 명령을 붙이는 쪽(#275)이 이 오류의 처리
 * (재조회·운영 로그)를 정한다.
 *
 * 이 모듈은 프로덕션 인스턴스를 만들지 않는다(D14) — 조립은 은행 명령을 붙이는 쪽이 맡는다.
 */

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
  /**
   * 트랜잭션 서비스의 입출금. 반환값(`{ bankGold }`)은 아직 쓰지 않으므로 `Promise<unknown>`으로
   * 받는다 — 반환값 전달은 S4가 붙인다.
   */
  readonly transactions: {
    readonly [K in 'deposit' | 'withdraw']: (
      ...args: Parameters<BankTransactionService[K]>
    ) => Promise<unknown>
  }
  /** 보류 스냅샷에 환불·크레딧을 반영하지 못했을 때 error를 남긴다(console 금지). */
  readonly logger: RebaseLogger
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

/**
 * 비동기 구간 공통 골격 — open 대기 → 트랜잭션 → 커밋/abort 반영 → `release()`.
 * 반영과 release는 같은 동기 블록에서 일어난다(D9): 트랜잭션 await가 끝난 뒤 반영 함수가 돌고, 이어서
 * finally가 await 없이 release한다. `try/finally`로 예상 밖 예외에도 abort 반영과 release를 보장한다.
 */
async function runFenced(
  opened: Promise<FenceHandle>,
  transact: () => Promise<unknown>,
  onCommit: () => void,
  onAbort: () => void,
): Promise<void> {
  let handle: FenceHandle | undefined
  let committed = false
  try {
    handle = await opened
    await transact()
    committed = true
    onCommit()
  } catch (error) {
    if (!committed) onAbort()
    throw error
  } finally {
    handle?.release()
  }
}

export class BankGoldCoordinator {
  constructor(private readonly deps: BankGoldCoordinatorDeps) {}

  /** 입금(캐릭터 → 은행). 첫 await 전 실패는 동기 throw, 이후는 reject. */
  deposit(characterId: string, bankAccountId: string, amount: number): Promise<void> {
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
    return runFenced(
      opened,
      () =>
        this.deps.transactions.deposit(characterId, bankAccountId, amount, () =>
          this.requireBaseGold(characterId),
        ),
      () => this.remarkLiveBase(characterId),
      () => this.applyToBase(characterId, amount, 'deposit-refund'),
    )
  }

  /** 출금(은행 → 캐릭터). 첫 await 전 실패는 동기 throw, 이후는 reject. */
  withdraw(characterId: string, bankAccountId: string, amount: number): Promise<void> {
    this.assertPreconditions(characterId, bankAccountId, amount)
    // 라이브 금화는 커밋 전까지 바꾸지 않는다 — 커밋 전 크레딧을 쓰게 두지 않는다(D6).
    const opened = this.openFence(characterId, bankAccountId)
    return runFenced(
      opened,
      () =>
        this.deps.transactions.withdraw(
          characterId,
          bankAccountId,
          amount,
          () => this.requireBaseGold(characterId) + amount,
        ),
      () => this.applyToBase(characterId, amount, 'withdraw-credit'),
      () => this.remarkLiveBase(characterId),
    )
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
