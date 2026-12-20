import { BankGoldCoordinator } from '../bank/bankGoldCoordinator.js'
import { createBankLane, type BankLane } from '../bank/bankLane.js'
import type { BankTransactionService } from '../bank/bankTransactionService.js'
import type { BankRepository } from '../repo/bankRepository.js'
import type { ObjectRepository } from '../repo/objectRepository.js'
import type { FenceHandle, FenceKey } from '../save/keyFence.js'
import type { MarkObjectDeleted } from '../save/markObjectDeleted.js'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import {
  CHARACTERS_COLLECTION,
  createRebaseCharacterSnapshotGold,
  type MarkCharacterDirty,
  type RawMarkDirty,
} from '../world/markCharacterDirty.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'

/**
 * 은행 명령 조립 입력 — 라이브 월드 묶음이 아니라 별도 인자로 `index.ts` → `buildApp` →
 * `registerWebsocket` → `buildGameCommandDeps`를 탄다(스펙 D13, `liveWorldWiring.ts`를 늘리지 않는다).
 */
export interface BankWiringInputs {
  /** 입출금 트랜잭션과 커밋 결과 판정용 잔고 조회(D9). */
  readonly transactions: Pick<BankTransactionService, 'deposit' | 'withdraw' | 'readBankGold'>
  /** 계좌를 캐릭터 id로 찾고(잔액) 없으면 만든다(입금·출금, D6). */
  readonly bankAccounts: Pick<BankRepository, 'findByOwner' | 'ensureForOwner'>
  /** `SaveEngine.openFence` — 실패는 동기 throw. */
  readonly openFence: (keys: readonly FenceKey[]) => Promise<FenceHandle>
  /** `SaveEngine.peekPending(collection, id)` — 검증 전 보류 스냅샷. */
  readonly peekPending: (collection: string, id: string) => unknown
  /** 원시 `markDirty` — 보류 캐릭터 스냅샷 gold 재마킹 헬퍼가 쓴다. */
  readonly markDirty: RawMarkDirty
  /** 새 은행 계좌 문서 `_id` 생성기(`ensureForOwner`의 insert 값). */
  readonly newBankAccountId: () => string
  /** `ObjectRepository.findByOwner` — 보관 집합의 저장소 쪽 조회(`loadBankVault`, D11). */
  readonly findObjectsByOwner: ObjectRepository['findByOwner']
  /** `SaveEngine.peekPendingObjects` — 보관 집합에 겹칠 objects 보류 스냅샷(검증 전 원시 값). */
  readonly peekPendingObjects: () => ReadonlyArray<unknown>
}

/**
 * 은행이 쓰는 아이템 명령 seam. 아이템 명령 묶음(`ItemCommandDeps`)과 같은 인스턴스를 받지만 그 타입을
 * import하지 않고 필드만 구조적으로 받는다 — `itemCommandDeps.ts`는 라우터에 닿으므로 import하면 순환이
 * 생긴다(`shopDeps.ts` 선례).
 */
export interface BankItemDeps {
  readonly markCharacterDirty: MarkCharacterDirty
  /** 물품 소유 이동(owner 교체)의 write-behind 마킹(D10). */
  readonly markObjectDirty: MarkObjectDirty
  /** 받아에서 사라지는 물건·금화 물건의 툼스톤 마킹(S13). */
  readonly markObjectDeleted: MarkObjectDeleted
}

/**
 * 은행 명령 의존 묶음.
 *
 * - 라이브 registry·방 리졸버·송신기·이름·flags 리졸버·로거·틱 시계는 시전 deps 인스턴스다(#3). 비동기 결과는
 *   `sendToCharacter`로 보낸다(D3). 틱 시계는 정착 때 `character:stats`의 유효 최대치 판정 시각이다.
 * - `markCharacterDirty`·`markObjectDirty`·`markObjectDeleted`는 아이템 명령 묶음의 인스턴스다.
 * - `findObjectsByOwner`·`peekPendingObjects`는 조립 입력 그대로다 — 보관 집합 읽기(`loadBankVault`)가 쓴다.
 * - `coordinator`·`lane`은 조립 때 한 번 만든 인스턴스다(D13).
 *
 * 라우터 모듈을 import하지 않는다(순환 방지, `shopDeps.ts` 선례).
 */
export type BankHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'sendToCharacter'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'logger'
  | 'now'
> &
  BankItemDeps & {
    readonly bankAccounts: BankWiringInputs['bankAccounts']
    readonly newBankAccountId: () => string
    readonly findObjectsByOwner: BankWiringInputs['findObjectsByOwner']
    readonly peekPendingObjects: BankWiringInputs['peekPendingObjects']
    readonly coordinator: Pick<BankGoldCoordinator, 'deposit' | 'withdraw'>
    readonly lane: BankLane
  }

/**
 * 은행 명령 묶음을 조립한다 — 받은 인스턴스는 참조 그대로 싣고(`assembleShopDeps` 선례), 보류 스냅샷 재마킹
 * 헬퍼·금화 조정기·직렬 레인은 이 호출에서 한 번씩 만든다.
 */
export function assembleBankDeps(
  castDeps: CastHandlerDeps,
  itemDeps: BankItemDeps,
  inputs: BankWiringInputs,
): BankHandlerDeps {
  const { logger } = castDeps
  const coordinator = new BankGoldCoordinator({
    liveRegistry: castDeps.liveRegistry,
    fence: { openFence: (keys) => inputs.openFence(keys) },
    peekPendingCharacter: (id) => inputs.peekPending(CHARACTERS_COLLECTION, id),
    markCharacterDirty: itemDeps.markCharacterDirty,
    rebaseCharacterSnapshotGold: createRebaseCharacterSnapshotGold(inputs.markDirty, logger),
    transactions: inputs.transactions,
    logger,
  })
  // 작업 하나의 throw·reject는 레인을 멈추지 않는다 — 흔적만 남긴다(§3.3).
  const lane = createBankLane({
    onTaskError: (err, characterId) => {
      logger.error({ err, characterId }, 'bank lane: 은행 작업이 예상 밖 오류로 끝났다')
    },
  })
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    sendToCharacter: castDeps.sendToCharacter,
    sendToRoom: castDeps.sendToRoom,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    logger,
    now: castDeps.now,
    markCharacterDirty: itemDeps.markCharacterDirty,
    markObjectDirty: itemDeps.markObjectDirty,
    markObjectDeleted: itemDeps.markObjectDeleted,
    bankAccounts: inputs.bankAccounts,
    newBankAccountId: inputs.newBankAccountId,
    findObjectsByOwner: inputs.findObjectsByOwner,
    peekPendingObjects: inputs.peekPendingObjects,
    coordinator,
    lane,
  }
}
