import { expect, vi, type Mock, type MockInstance } from 'vitest'
import { serverEventSchema, type ObjectInstance, type ServerEvent } from 'shared'
import type { BankVault } from '../../bank/bankVault.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDeleted } from '../../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { createMarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { RBANK } from '../../world/roomFlags.js'
import { makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import type { BankVaultScene, BankVaultTradeDeps } from './bankVaultTrade.js'

/**
 * 은행 보관물 적용 단계 테스트 공용 하네스(test-only) — 실 레지스트리·실 `DirtyTracker` 마킹·실 방 송신기를 쓰고,
 * 본인·관찰자 송신과 마킹을 한 기록에 순서대로 남긴다.
 */

export const CHAR_ID = 'char-1'
export const OBSERVER_ID = 'observer'
export const SEER_ID = 'seer'
export const BANK_ID = '650000000000000000000ba1'
export const OBJECTS = 'objects'
export const NOW = 700

export function vaultOf(items: readonly ObjectInstance[], created = false): BankVault {
  return { bankAccountId: BANK_ID, created, items }
}

/** 보관 집합 n개 — 은행 소유 채움 물건. */
export function filler(n: number): ObjectInstance[] {
  return Array.from({ length: n }, (_, i) =>
    makeObjectInstance({ _id: `v-${String(i)}`, owner: { type: 'bank', id: BANK_ID } }),
  )
}

/** 은행 소유 보관 물건. */
export function held(id: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, owner: { type: 'bank', id: BANK_ID }, ...overrides })
}

/** 명령한 은행 방 — 행위자와 관찰자 둘이 있다. 적용 단계는 방을 읽기만 하므로 모든 사례가 같이 쓴다. */
const bankRoom = makeRoom({
  roomId: 1027,
  flags: roomFlags(RBANK),
  occupants: new Set([CHAR_ID, OBSERVER_ID, SEER_ID]),
})

export const scene: BankVaultScene = {
  characterId: CHAR_ID,
  correlationId: 's1',
  room: bankRoom,
}

export function ruleError(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 's1' }
}

export interface TradeSetupOptions {
  readonly inventory: readonly ObjectInstance[]
  readonly flags?: Record<string, string>
  readonly gold?: number
}

export interface TradeHarness {
  readonly deps: BankVaultTradeDeps
  readonly registry: LiveCharacterRegistry
  readonly register: MockInstance<LiveCharacterRegistry['register']>
  readonly tracker: DirtyTracker
  /** 마킹 순서 기록 — `object:<id>`·`deleted:<id>`·`character`. */
  readonly marks: readonly string[]
  readonly markObjectDirty: Mock<BankVaultTradeDeps['markObjectDirty']>
  readonly markObjectDeleted: Mock<BankVaultTradeDeps['markObjectDeleted']>
  readonly markCharacterDirty: Mock<BankVaultTradeDeps['markCharacterDirty']>
  readonly logger: { readonly error: Mock }
  /** 행위자에게 보낸 이벤트. */
  readonly self: () => ServerEvent[]
  /** 행위자가 아닌 수신자에게 보낸 (id, 이벤트). */
  readonly observed: () => { id: string; event: ServerEvent }[]
  readonly log: readonly { id: string; event: ServerEvent }[]
  readonly inventoryIds: () => string[] | undefined
  readonly live: () => LiveCharacter | undefined
}

export function setupTrade(options: TradeSetupOptions): TradeHarness {
  const registry = createLiveCharacterRegistry()
  registry.register({
    character: makeCharacter({ _id: CHAR_ID, gold: options.gold ?? 1000 }),
    inventory: [...options.inventory],
  })
  const register = vi.spyOn(registry, 'register')
  const tracker = new DirtyTracker()
  const marks: string[] = []
  const markObjectDirty = vi.fn<BankVaultTradeDeps['markObjectDirty']>(
    createMarkObjectDirty((c, id, s) => {
      marks.push(`object:${id}`)
      tracker.markDirty(c, id, s)
    }),
  )
  const markObjectDeleted = vi.fn<BankVaultTradeDeps['markObjectDeleted']>(
    createMarkObjectDeleted((c, id, s) => {
      marks.push(`deleted:${id}`)
      tracker.markDirtyRelocating(c, id, s)
    }),
  )
  const markCharacterDirty = vi.fn<BankVaultTradeDeps['markCharacterDirty']>(
    createMarkCharacterDirty((c, id, s) => {
      marks.push('character')
      tracker.markDirty(c, id, s)
    }),
  )
  const log: { id: string; event: ServerEvent }[] = []
  const sendToCharacter = vi.fn((id: string, e: ServerEvent) => {
    expect(serverEventSchema.safeParse(e).success).toBe(true)
    log.push({ id, event: e })
  })
  const logger = { error: vi.fn() }
  const deps: BankVaultTradeDeps = {
    liveRegistry: registry,
    sendToCharacter,
    sendToRoom: createRoomBroadcast({ sendToCharacter, logger }),
    resolveCharacterName: (id) => (id === CHAR_ID ? '테스토스' : undefined),
    resolveActorFlags: (id) => options.flags?.[id] ?? '',
    logger,
    now: () => NOW,
    markObjectDirty,
    markObjectDeleted,
    markCharacterDirty,
  }
  return {
    deps,
    registry,
    register,
    tracker,
    marks,
    markObjectDirty,
    markObjectDeleted,
    markCharacterDirty,
    logger,
    self: () => log.filter(({ id }) => id === CHAR_ID).map(({ event: e }) => e),
    observed: () => log.filter(({ id }) => id !== CHAR_ID),
    log,
    inventoryIds: () => registry.get(CHAR_ID)?.inventory.map((o) => o._id),
    live: () => registry.get(CHAR_ID),
  }
}
