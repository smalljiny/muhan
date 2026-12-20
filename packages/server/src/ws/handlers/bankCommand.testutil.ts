import { expect, vi, type Mock } from 'vitest'
import {
  serverEventSchema,
  type BankAccount,
  type BankCommand,
  type Character,
  type ObjectInstance,
  type ObjectOwner,
  type ServerEvent,
} from 'shared'
import type { BankGoldResult } from '../../bank/bankGoldCoordinator.js'
import { CharacterNotLiveError } from '../../bank/bankGoldCoordinator.js'
import { createBankLane, type BankLane } from '../../bank/bankLane.js'
import { InsufficientFundsError } from '../../bank/bankTransactionService.js'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDeleted, OBJECTS_COLLECTION } from '../../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { RBANK } from '../../world/roomFlags.js'
import { makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import type { BankHandlerDeps } from '../bankDeps.js'
import type { SendToRoom } from '../roomBroadcast.js'
import type { ActorContext } from '../actorContext.js'
import { createBankHandler } from './bankCommand.js'

/**
 * 은행 명령 핸들러 테스트 공용 하네스(test-only).
 *
 * 실 라이브 레지스트리·실 직렬 레인·실 `DirtyTracker` 기반 캐릭터 마킹에 fake 계좌 저장소와 fake 금화 조정기를
 * 붙인다. fake 조정기는 핸들러가 보는 계약만 흉내 낸다 — 첫 await 전 실패는 동기 throw(라이브 없음·입금 소지금
 * 부족), 입금은 라이브 금화를 먼저 예약 차감하고, 정착 때 라이브가 있으면 재마킹한다. `pause()`로 정착을 붙잡아
 * 레인 대기 상황을 만든다.
 */

export const CHAR_ID = 'char-1'
export const ACCOUNT_ID = '650000000000000000000ba1'
export const NEW_ACCOUNT_ID = '650000000000000000000ba2'
export const NOW = 500

export const actor: ActorContext = { accountId: 'acc-1', characterId: CHAR_ID }

export interface BankSetupOptions {
  /** 방이 은행(RBANK)인지. 기본 true. */
  readonly bankRoom?: boolean
  readonly character?: Partial<Character>
  /** 기존 계좌 잔고. `null`이면 계좌가 없다. 기본 0냥 계좌. */
  readonly bankGold?: number | null
  /** 행위자 라이브 소지품. 기본 빈 배열. */
  readonly inventory?: readonly ObjectInstance[]
  /** 저장소의 보관 물건 — owner를 기존 계좌(`ACCOUNT_ID`)로 바꿔 싣는다. */
  readonly vault?: readonly ObjectInstance[]
}

type CoordinatorDeposit = BankHandlerDeps['coordinator']['deposit']
type CoordinatorWithdraw = BankHandlerDeps['coordinator']['withdraw']

export interface BankHarness {
  readonly deps: BankHandlerDeps
  readonly registry: LiveCharacterRegistry
  readonly tracker: DirtyTracker
  readonly lane: BankLane
  readonly submit: Mock
  readonly coordinator: {
    readonly deposit: Mock<CoordinatorDeposit>
    readonly withdraw: Mock<CoordinatorWithdraw>
  }
  readonly findByOwner: Mock<BankHandlerDeps['bankAccounts']['findByOwner']>
  readonly ensureForOwner: Mock<BankHandlerDeps['bankAccounts']['ensureForOwner']>
  readonly findObjectsByOwner: Mock<BankHandlerDeps['findObjectsByOwner']>
  readonly markObjectDirty: Mock<BankHandlerDeps['markObjectDirty']>
  readonly sendToCharacter: Mock<BankHandlerDeps['sendToCharacter']>
  readonly sendToRoom: Mock<SendToRoom>
  readonly releaseStealth: Mock
  readonly logger: { readonly error: Mock }
  /** 핸들러 원 반환값. */
  readonly run: (command: BankCommand) => unknown
  /** 행위자에게 보낸 이벤트(스키마 검증 포함). */
  readonly sent: () => ServerEvent[]
  readonly live: () => Character
  /** 라이브 소지품 `_id` 목록. */
  readonly inventoryIds: () => string[]
  /** objects 라우트 대기 스냅샷(tracker 기준). */
  readonly pendingObject: (id: string) => unknown
  /** 계좌 잔고(없으면 undefined). */
  readonly bankGold: () => number | undefined
  /** 이후 조정기 정착을 붙잡는다 — 돌려받은 함수를 부르면 놓아준다. */
  readonly pause: () => () => void
}

/** 레인·조정기 정착을 끝까지 흘려보낸다(모든 단계가 microtask라 macrotask 한 번이면 끝난다). */
export async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

export function setupBank(options: BankSetupOptions = {}): BankHarness {
  const registry = createLiveCharacterRegistry()
  registry.register({
    character: makeCharacter({ _id: CHAR_ID, gold: 1000, ...options.character }),
    inventory: [...(options.inventory ?? [])],
  })
  const room = makeRoom({ flags: options.bankRoom === false ? roomFlags() : roomFlags(RBANK) })
  const tracker = new DirtyTracker()
  const markCharacterDirty = createMarkCharacterDirty((c, id, s) => tracker.markDirty(c, id, s))
  const accounts = new Map<string, BankAccount>()
  const initialGold = options.bankGold === undefined ? 0 : options.bankGold
  if (initialGold !== null) {
    accounts.set(CHAR_ID, { _id: ACCOUNT_ID, owner: CHAR_ID, gold: initialGold, schemaVersion: 1 })
  }
  const accountById = (id: string): BankAccount => {
    const found = [...accounts.values()].find((account) => account._id === id)
    if (found === undefined) throw new Error(`fake: 계좌 없음 ${id}`)
    return found
  }

  let gate: Promise<void> | undefined
  const pause = (): (() => void) => {
    let release = (): void => undefined
    gate = new Promise<void>((resolve) => {
      release = () => {
        gate = undefined
        resolve()
      }
    })
    return release
  }

  const setLiveGold = (delta: number, mark: boolean): void => {
    const current = registry.get(CHAR_ID)
    if (current === undefined) return
    const character = { ...current.character, gold: current.character.gold + delta }
    registry.register({ ...current, character })
    if (mark) markCharacterDirty(CHAR_ID, character)
  }

  const deposit = vi.fn<CoordinatorDeposit>((characterId, bankAccountId, amount) => {
    const live = registry.get(characterId)
    if (live === undefined) throw new CharacterNotLiveError(characterId)
    if (live.character.gold < amount) {
      throw new InsufficientFundsError('characters', characterId, amount)
    }
    setLiveGold(-amount, false)
    const held = gate
    return (async (): Promise<BankGoldResult> => {
      await held
      const account = accountById(bankAccountId)
      const next = { ...account, gold: account.gold + amount }
      accounts.set(account.owner, next)
      setLiveGold(0, true)
      return { bankGold: next.gold }
    })()
  })

  const withdraw = vi.fn<CoordinatorWithdraw>((characterId, bankAccountId, amount) => {
    if (registry.get(characterId) === undefined) throw new CharacterNotLiveError(characterId)
    const held = gate
    return (async (): Promise<BankGoldResult> => {
      await held
      const account = accountById(bankAccountId)
      if (account.gold < amount) {
        setLiveGold(0, true)
        throw new InsufficientFundsError('bankAccounts', bankAccountId, amount)
      }
      const next = { ...account, gold: account.gold - amount }
      accounts.set(account.owner, next)
      setLiveGold(amount, true)
      return { bankGold: next.gold }
    })()
  })

  const findByOwner = vi.fn<BankHandlerDeps['bankAccounts']['findByOwner']>((owner) =>
    Promise.resolve(accounts.get(owner) ?? null),
  )
  const ensureForOwner = vi.fn<BankHandlerDeps['bankAccounts']['ensureForOwner']>(
    (owner, newId) => {
      const existing = accounts.get(owner)
      if (existing !== undefined) return Promise.resolve({ account: existing, created: false })
      const account: BankAccount = { _id: newId, owner, gold: 0, schemaVersion: 1 }
      accounts.set(owner, account)
      return Promise.resolve({ account, created: true })
    },
  )

  // 저장소 보관 물건 — 계좌 owner 역참조 조회만 흉내 낸다(보류 겹치기는 실제 loadBankVault가 한다).
  const stored = (options.vault ?? []).map((object): ObjectInstance => ({
    ...object,
    owner: { type: 'bank', id: ACCOUNT_ID },
  }))
  const findObjectsByOwner = vi.fn<BankHandlerDeps['findObjectsByOwner']>((owner: ObjectOwner) =>
    Promise.resolve(stored.filter((o) => o.owner.type === owner.type && o.owner.id === owner.id)),
  )
  const markObjectDirty = vi.fn<BankHandlerDeps['markObjectDirty']>(
    createMarkObjectDirty((c, id, s) => tracker.markDirty(c, id, s)),
  )
  const markObjectDeleted = createMarkObjectDeleted((c, id, s) =>
    tracker.markDirtyRelocating(c, id, s),
  )
  const peekPendingObjects = (): ReadonlyArray<unknown> =>
    tracker.peekCollection(OBJECTS_COLLECTION).map((entry) => entry.snapshot)

  const logger = { error: vi.fn() }
  const lane = createBankLane({
    onTaskError: (err, characterId) => {
      logger.error({ err, characterId }, 'lane')
    },
  })
  const submit = vi.spyOn(lane, 'submit')
  const sendToCharacter = vi.fn<BankHandlerDeps['sendToCharacter']>()
  const sendToRoom = vi.fn<SendToRoom>()
  // 은행 deps에는 없는 은신 해제 헬퍼 — 핸들러가 다른 경로로 닿지 않는지 확인하는 감시용 필드다(D17).
  const releaseStealth = vi.fn()
  const deps = {
    liveRegistry: registry,
    resolveRoom: (id: string) => (id === CHAR_ID ? room : undefined),
    sendToCharacter,
    sendToRoom,
    resolveCharacterName: () => '테스토스',
    resolveActorFlags: () => '',
    logger,
    now: () => NOW,
    markCharacterDirty,
    markObjectDirty,
    markObjectDeleted,
    findObjectsByOwner,
    peekPendingObjects,
    bankAccounts: { findByOwner, ensureForOwner },
    newBankAccountId: () => NEW_ACCOUNT_ID,
    coordinator: { deposit, withdraw },
    lane,
    releaseStealth,
  } satisfies BankHandlerDeps & { readonly releaseStealth: Mock }
  const handler = createBankHandler(deps)

  return {
    deps,
    registry,
    tracker,
    lane,
    submit,
    coordinator: { deposit, withdraw },
    findByOwner,
    ensureForOwner,
    findObjectsByOwner,
    markObjectDirty,
    sendToCharacter,
    sendToRoom,
    releaseStealth,
    logger,
    run: (command) => handler(command, actor),
    sent: () => {
      const events = sendToCharacter.mock.calls.map(([id, event]) => {
        expect(id).toBe(CHAR_ID)
        return event
      })
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
    live: () => {
      const live = registry.get(CHAR_ID)
      if (live === undefined) throw new Error('라이브 엔트리가 없다')
      return live.character
    },
    inventoryIds: () => registry.get(CHAR_ID)?.inventory.map((o) => o._id) ?? [],
    pendingObject: (id) => tracker.peek(OBJECTS_COLLECTION, id)?.snapshot,
    bankGold: () => accounts.get(CHAR_ID)?.gold,
    pause,
  }
}

/** 규칙 거부 이벤트. */
export function ruleError(message: string, correlationId = 'b1'): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId }
}

export const balance = (id = 'b1'): BankCommand => ({ type: 'item:bank', action: 'balance', id })

export function deposit(amount: number | 'all' | undefined, id = 'b1'): BankCommand {
  return goldMove('deposit', amount, id)
}

export function withdraw(amount: number | 'all' | undefined, id = 'b1'): BankCommand {
  return goldMove('withdraw', amount, id)
}

function goldMove(
  action: 'deposit' | 'withdraw',
  amount: number | 'all' | undefined,
  id: string,
): BankCommand {
  if (amount === 'all') return { type: 'item:bank', action, all: true, id }
  if (amount === undefined) return { type: 'item:bank', action, id }
  return { type: 'item:bank', action, amount, id }
}

export const list = (id = 'b1'): BankCommand => ({ type: 'item:bank', action: 'list', id })

/** 보관 — 이름(+서수)이나 `모두`(`all`, 선택 `모든X` 이름). */
export function store(
  target: string | { readonly all: true; readonly target?: string },
  ordinal?: number,
  id = 'b1',
): BankCommand {
  if (typeof target === 'string') {
    return ordinal === undefined
      ? { type: 'item:bank', action: 'store', target, id }
      : { type: 'item:bank', action: 'store', target, ordinal, id }
  }
  return target.target === undefined
    ? { type: 'item:bank', action: 'store', all: true, id }
    : { type: 'item:bank', action: 'store', all: true, target: target.target, id }
}

/** 받아 — 이름(+서수), `모두`(`all`, 선택 `모든X` 이름), 인자 없음(`undefined`). */
export function retrieve(
  target: string | { readonly all: true; readonly target?: string } | undefined,
  ordinal?: number,
  id = 'b1',
): BankCommand {
  if (target === undefined) return { type: 'item:bank', action: 'retrieve', id }
  if (typeof target === 'string') {
    return ordinal === undefined
      ? { type: 'item:bank', action: 'retrieve', target, id }
      : { type: 'item:bank', action: 'retrieve', target, ordinal, id }
  }
  return target.target === undefined
    ? { type: 'item:bank', action: 'retrieve', all: true, id }
    : { type: 'item:bank', action: 'retrieve', all: true, target: target.target, id }
}
