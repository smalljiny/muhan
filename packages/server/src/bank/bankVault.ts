import {
  canCarry,
  matchesTargetName,
  objectSchema,
  objectTombstoneSchema,
  weightOf,
  type CarrierState,
  type ObjectInstance,
  type ObjectOwner,
} from 'shared'
import { compareInventoryOrder } from '../items/inventoryOrder.js'
import { DM } from '../combat/constants.js'
import { isAddableAmount } from '../economy/moneyService.js'
import { toWeightNode } from '../items/carryState.js'
import { OEVENT, ONEWEV } from '../items/flags.js'
import { takeAllTransition } from '../items/flagTransitions.js'
import { MONEY } from '../items/taxonomy.js'
import type { BankRepository } from '../repo/bankRepository.js'
import {
  F_ISSET,
  OCONTN,
  OHIDDN,
  OINVIS,
  ONOTAK,
  OSCENE,
  OWTLES,
  PDINVI,
} from '../world/hexFlags.js'

/**
 * 은행 보관 집합 — 읽기(저장소 + objects 보류 스냅샷 겹치기)와 `모두` 보관·인출의 순수 판정(스펙 §3.5, D10·D11·D12).
 *
 * 은행 소유 물건은 라이브 그래프에 없다. 기준은 "저장소 + objects pending"이고, 명령마다 읽는다(세션 캐시 없음, D11).
 * 소유 이동은 이 모듈이 하지 않는다 — 적용 단계(`ws/handlers/bankVaultTrade.ts`)가 판정 결과를 보고
 * `markObjectDirty`(owner 교체)로 옮긴다(D10).
 *
 * 보관함 순서는 소지품과 같은 순서 비교(`compareInventoryOrder`: 이름 → adjustment → `_id` 바이트)로 정한다(D12).
 * 비교 호출은 이 파일 한 곳에만 둔다.
 */

/** slot 한도(오라클 shotsmax = 200, bank.c `load_bank` 실패 시 기본값). 보관 집합 길이가 이 값 이상이면 거부한다. */
export const BANK_SLOT_LIMIT = 200

/** 보관함 순서 비교(D12) — 이 파일의 유일한 정렬 비교 지점이다. */
function compareVaultOrder(a: ObjectInstance, b: ObjectInstance): number {
  return compareInventoryOrder(a, b)
}

/** 최소 logger seam — 손상 스냅샷을 삼킬 때 흔적을 남긴다(무로그 삼킴 금지). */
export interface BankVaultLogger {
  error(context: Record<string, unknown>, message: string): void
}

/**
 * 저장소 보관 집합 위에 objects 라우트의 미영속 스냅샷(문서·툼스톤)을 겹친다.
 *
 * 규칙(pending 순서대로 적용 — 같은 id의 뒤 스냅샷이 이긴다):
 *  - 툼스톤 id → 제외(삭제 대기 중인 문서가 되살아나지 않는다 — `모두` 받아의 금화 물건)
 *  - owner가 이 계좌인 문서 → 추가 또는 같은 id 교체(보관 대기 중인 문서)
 *  - owner가 다른 주체(캐릭터·다른 계좌)인 문서 → 제외(저장소에 같은 id가 있어도 — 인출로 소유가 옮겨 갔다)
 *  - 결과는 보관함 순서(D12)
 *
 * pending은 save 계층이 검증 없이 보관한 원시 스냅샷(`unknown`)이라 여기서 툼스톤·문서 스키마로 검증한다. 둘 다
 * 아니면 error 1건을 남기고 그 건만 건너뛴다 — 손상 스냅샷 하나 때문에 은행 명령 전체가 막히지 않게 한다.
 *
 * 캐릭터용 `world/overlayPendingObjects.ts`를 일반화하지 않고 따로 둔다 — 병행 토픽 #137이 그쪽 정렬 줄을 고친다(§3.10).
 * 입력을 변경하지 않는다. 겹친 문서는 safeParse가 새로 만든 값이라 대기 중인 스냅샷과 참조를 공유하지 않는다.
 */
export function overlayPendingBankHoldings(
  stored: readonly ObjectInstance[],
  pending: ReadonlyArray<unknown>,
  bankAccountId: string,
  logger: BankVaultLogger,
): ObjectInstance[] {
  const byId = new Map<string, ObjectInstance>(stored.map((obj) => [obj._id, obj]))

  for (const snapshot of pending) {
    const tombstone = objectTombstoneSchema.safeParse(snapshot)
    if (tombstone.success) {
      byId.delete(tombstone.data._id)
      continue
    }

    const doc = objectSchema.safeParse(snapshot)
    if (!doc.success) {
      logger.error(
        { bankAccountId, issues: doc.error.issues },
        'bank vault: pending objects 스냅샷 검증 실패 — 그 건만 건너뛴다',
      )
      continue
    }

    const { owner } = doc.data
    if (owner.type === 'bank' && owner.id === bankAccountId) {
      byId.set(doc.data._id, doc.data)
    } else {
      byId.delete(doc.data._id)
    }
  }

  return [...byId.values()].sort(compareVaultOrder)
}

/** `loadBankVault` 의존 — 계좌 보장, objects 보류 스냅샷 조회, 저장소 owner 역참조. */
export interface LoadBankVaultDeps {
  readonly bankAccounts: Pick<BankRepository, 'ensureForOwner'>
  /** 새 은행 계좌 문서 `_id` 생성기(`ensureForOwner`의 insert 값). */
  readonly newBankAccountId: () => string
  /** `SaveEngine.peekPendingObjects()` — 검증 전 objects 보류 스냅샷(문서·툼스톤). */
  readonly peekPendingObjects: () => ReadonlyArray<unknown>
  /** `ObjectRepository.findByOwner` — owner 역참조 조회. */
  readonly findObjectsByOwner: (owner: ObjectOwner) => Promise<ObjectInstance[]>
  readonly logger: BankVaultLogger
}

/** 읽은 보관 집합. */
export interface BankVault {
  readonly bankAccountId: string
  /** 이번 읽기가 계좌를 새로 만들었는지 — `보관물`(인자 없음)의 헤더 없는 빈 목록 판정에 쓴다. */
  readonly created: boolean
  /** 보관함 순서의 겹친 보관 집합. */
  readonly items: readonly ObjectInstance[]
}

/**
 * 캐릭터의 보관 집합을 읽는다(스펙 §3.5 보관 집합 읽기).
 *
 * 1. `ensureForOwner`로 계좌 id를 얻는다 — 보관의 목적지 존재가 여기서 보장된다(T8).
 * 2. 같은 동기 구간에서 `peekPendingObjects()`를 읽고 저장소 조회를 시작한다(hydrate 선형화 지점과 같은 형태).
 *    조회를 await한 뒤에 pending을 읽으면 그 사이 ack된 스냅샷이 pending에서도, 이미 낡은 조회 결과에도 없어
 *    소유 이동이 사라진다. 반대 순서는 그 사이 flush된 스냅샷이 DB 값과 같아 안전하고, 새 마킹은 레인
 *    직렬화 때문에 이 작업이 끝나기 전에 생기지 않는다.
 * 3. `overlayPendingBankHoldings`로 겹친다.
 */
export async function loadBankVault(
  deps: LoadBankVaultDeps,
  characterId: string,
): Promise<BankVault> {
  const { account, created } = await deps.bankAccounts.ensureForOwner(
    characterId,
    deps.newBankAccountId(),
  )
  const bankAccountId = account._id
  // 선형화 지점 — pending 조회와 저장소 조회 시작 사이에 await를 두지 않는다.
  const pending = deps.peekPendingObjects()
  const stored = await deps.findObjectsByOwner({ type: 'bank', id: bankAccountId })
  const items = overlayPendingBankHoldings(stored, pending, bankAccountId, deps.logger)
  return { bankAccountId, created, items }
}

// ---------------------------------------------------------------------------
// `모두` 보관 — 오라클 `drop_all_bank`(bank.c:389-482)
// ---------------------------------------------------------------------------

/** `planStoreAll` 입력. */
export interface StoreAllInput {
  /** 보관하는 사람의 전 소지품(착용·미착용 혼재), 소지품 순서. */
  readonly inventory: readonly ObjectInstance[]
  /** 지금 보관 집합 길이(오라클 shotscur). */
  readonly vaultSize: number
  /** 관찰자 P-flag hex 스냅샷 — OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 보관하는 사람 class — DM(12) 이상이면 퀘스트 아이템을 건너뛰지 않는다. */
  readonly observerClass: number
  /** `모든X`의 X. 없으면 `모두`(전체). */
  readonly filter?: string
}

/** `모두` 보관 판정 결과 — 둘 다 소지품 순서, 입력 원소 참조. */
export interface StoreAllPlan {
  /** 보관할 소지품. */
  readonly stored: readonly ObjectInstance[]
  /** OCONTN·slot 가득으로 보관하지 못한 소지품 — "더이상 물건을 보관시킬 수 없습니다." 안내 대상. */
  readonly failed: readonly ObjectInstance[]
}

/** 자격(bank.c:410-411) + `모든X` 이름 필터. 포트는 제외를 먼저 하고 이름으로 거른다(`planPutAll`과 같은 판단). */
function isStoreAllCandidate(object: ObjectInstance, input: StoreAllInput): boolean {
  if (object.equipped) return false
  if (!F_ISSET(input.observerFlags, PDINVI) && F_ISSET(object.flags, OINVIS)) return false
  return input.filter === undefined || matchesTargetName(object, input.filter)
}

/**
 * 소지품을 보관함에 `모두` 보관하는 판정을 한다(bank.c:425-443, 앞 행이 이긴다):
 *  - questnum이고 class < DM → 안내 없이 건너뜀
 *  - OEVENT → 안내 없이 건너뜀
 *  - OCONTN(물건 인스턴스 flags) → `failed`
 *  - 누적 slot ≥ 200 → `failed`(중단하지 않고 계속 본다)
 *  - 그 밖 → `stored`, 누적 slot + 1
 *
 * 보관함 OCNDES 분기(:432-439)는 이식하지 않는다 — 은행 보관함은 `zero` 뒤 플래그를 세우지 않아 OCNDES가 될 수 없다.
 * 같은 이름 묶음(`obj_str(last_obj, n)`)은 하지 않는다 — 결과 이벤트가 이름 목록을 싣는다.
 *
 * 순수 함수다 — 입력을 변경하지 않는다. 누적은 지역 가변 배열로 한 번 훑는다(O(n²) 복사를 피한다).
 */
export function planStoreAll(input: StoreAllInput): StoreAllPlan {
  const stored: ObjectInstance[] = []
  const failed: ObjectInstance[] = []
  let slots = input.vaultSize
  for (const object of input.inventory) {
    if (!isStoreAllCandidate(object, input)) continue
    if (object.questnum > 0 && input.observerClass < DM) continue
    if (F_ISSET(object.flags, OEVENT)) continue
    if (F_ISSET(object.flags, OCONTN) || slots >= BANK_SLOT_LIMIT) {
      failed.push(object)
      continue
    }
    stored.push(object)
    slots += 1
  }
  return { stored, failed }
}

// ---------------------------------------------------------------------------
// `모두` 인출 — 오라클 `get_all_bank`(bank.c:484-583)
// ---------------------------------------------------------------------------

/** `planRetrieveAll` 입력. */
export interface RetrieveAllInput {
  /** 보관 집합, 보관함 순서(`loadBankVault`의 `items`). */
  readonly vault: readonly ObjectInstance[]
  /** 관찰자 P-flag hex 스냅샷 — OINVIS 게이트(PDINVI)에 쓴다. */
  readonly observerFlags: string
  /** 현재 소지금 — MONEY 가산 overflow 판정에 쓴다. */
  readonly gold: number
  /** 받기 전 소지 상태 — 호출부가 `carryState(live, flags)`로 만든다. */
  readonly carrier: CarrierState
  /** `모든X`의 X. 없으면 `모두`(전체). */
  readonly filter?: string
}

/** `모두` 인출 판정 결과 — 모두 보관함 순서. */
export interface RetrieveAllPlan {
  /** 소지품에 넣을 물건 — `takeAllTransition`을 적용한 새 객체(owner는 그대로, 바꾸는 것은 적용 단계다). */
  readonly taken: readonly ObjectInstance[]
  /** 소지금에 더하고 툼스톤으로 지울 MONEY 물건(입력 원소 참조). */
  readonly money: readonly ObjectInstance[]
  /** 무게·개수로 받지 못한 물건(입력 원소 참조) — "너무 무거워" 안내 대상. */
  readonly heavy: readonly ObjectInstance[]
  /** `money`의 각 항목을 더한 뒤의 소지금(오라클이 항목마다 문구를 낸다). */
  readonly goldNow: readonly number[]
  /**
   * 대상 수(오라클 `found`) — heavy·건너뛴 물건을 포함한다. "보관품이 아무것도 없습니다."(0)와 전부 건너뛴
   * 무문구 종료(> 0, 받은 것·heavy 없음)를 가른다(bank.c:566-578).
   */
  readonly found: number
}

/** 자격(bank.c:506-508) + `모든X` 이름 필터. 포트는 제외를 먼저 하고 이름으로 거른다. */
function isRetrieveAllCandidate(object: ObjectInstance, input: RetrieveAllInput): boolean {
  const { flags } = object
  if (F_ISSET(flags, OSCENE) || F_ISSET(flags, ONOTAK) || F_ISSET(flags, OHIDDN)) return false
  if (!F_ISSET(input.observerFlags, PDINVI) && F_ISSET(flags, OINVIS)) return false
  return input.filter === undefined || matchesTargetName(object, input.filter)
}

/**
 * 물건 하나를 받은 뒤의 소지 상태 — 새 객체(불변). 개수는 성공마다 1 는다(오라클 `cnt++`, bank.c:542 — MONEY 포함,
 * OCONTN 내용물은 더하지 않는다). 무게는 `weight_ply`를 다시 재는 오라클처럼 소지품에 실제로 들어간 물건만
 * 더한다(MONEY는 바로 사라져 0, OWTLES면 0).
 */
function carryAfterRetrieve(carrier: CarrierState, object: ObjectInstance): CarrierState {
  const entersInventory = object.type !== MONEY && !F_ISSET(object.flags, OWTLES)
  const weight = entersInventory ? weightOf(toWeightNode(object)) : 0
  return {
    ...carrier,
    weightCarried: carrier.weightCarried + weight,
    invCount: carrier.invCount + 1,
  }
}

/**
 * 보관함 물건을 `모두` 받는 판정을 한다(bank.c:520-555, 앞 행이 이긴다). 앞 성공이 바꾼 무게·개수·소지금으로
 * 매번 다시 본다.
 *  - `소지 무게 + 물건 무게 > 최대 || 개수 > 150` → `heavy`(중단하지 않는다). MONEY에도 적용한다(오라클 그대로).
 *  - OTEMPP 해제·OPERMT 승격(`takeAllTransition`, 오라클 :526-529·:533-534).
 *  - OEVENT이고 ONEWEV 아님 → 안내 없이 건너뜀(보관함에 남는다).
 *  - MONEY → 소지금 가산 + `money`(툼스톤 대상). 가산이 안전한 정수 밖이면 안내 없이 건너뜀(#196 D12).
 *  - 그 밖 → `taken`.
 *
 * 개수 누적은 오라클 `cnt++`를 그대로 따른다 — MONEY 성공도 1 늘리고, OCONTN 내용물은 더하지 않는다.
 *
 * 오라클과 다른 점:
 *  - 건너뛴 OEVENT 물건의 OTEMPP 해제는 보관함에 남기지 않는다 — 판정은 입력을 바꾸지 않는다.
 *  - 같은 이름 묶음(`obj_str(last_obj, n)`)은 하지 않는다 — 결과 이벤트가 이름 목록을 싣는다.
 *
 * 순수 함수다 — 입력을 변경하지 않는다.
 */
export function planRetrieveAll(input: RetrieveAllInput): RetrieveAllPlan {
  const taken: ObjectInstance[] = []
  const money: ObjectInstance[] = []
  const heavy: ObjectInstance[] = []
  const goldNow: number[] = []
  let carrier = input.carrier
  let gold = input.gold
  let found = 0
  for (const object of input.vault) {
    if (!isRetrieveAllCandidate(object, input)) continue
    found += 1
    if (!canCarry(carrier, toWeightNode(object), 'get')) {
      heavy.push(object)
      continue
    }
    const flags = takeAllTransition(object.flags)
    if (F_ISSET(flags, OEVENT) && !F_ISSET(flags, ONEWEV)) continue
    if (object.type === MONEY) {
      if (!isAddableAmount(gold, object.value)) continue
      gold += object.value
      money.push(object)
      goldNow.push(gold)
    } else {
      taken.push({ ...object, flags })
    }
    carrier = carryAfterRetrieve(carrier, object)
  }
  return { taken, money, heavy, goldNow, found }
}
