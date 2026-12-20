import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type ObjectInstance, type ServerEvent } from 'shared'
import { BANK_SLOT_LIMIT, type BankVault } from '../../bank/bankVault.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { OEVENT } from '../../items/flags.js'
import { F_SET, OCONTN, OHIDDN, OINVIS, OSCENE, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { RBANK } from '../../world/roomFlags.js'
import { flagsHex, makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { BANK_MESSAGES } from '../bankGates.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import {
  applyBankList,
  applyStore,
  applyStoreAll,
  type BankVaultTradeDeps,
} from './bankVaultTrade.js'

/**
 * 은행 보관물 적용 단계(bank-command-wiring 스펙 §3.5 보관 부분, D10) — 비동기 보관 집합 읽기 뒤 라이브를 다시
 * 해석해 인벤 제거 + `markObjectDirty`(owner 교체)로 소유를 옮긴다. 실 레지스트리·실 `DirtyTracker` 마킹·실 방
 * 송신기를 쓰고, 본인·관찰자 송신은 한 기록에 순서대로 남긴다.
 */

const CHAR_ID = 'char-1'
const OBSERVER_ID = 'observer'
const SEER_ID = 'seer'
const BANK_ID = '650000000000000000000ba1'
const OBJECTS = 'objects'

const sword = makeObjectInstance({ _id: 'o-sword', name: '장검', keys: ['장검'] })
const shield = makeObjectInstance({ _id: 'o-shield', name: '방패', keys: ['방패'] })
const bag = makeObjectInstance({ _id: 'o-bag', name: '보따리', flags: flagsHex(OCONTN) })
const event = makeObjectInstance({ _id: 'o-event', name: '부적', flags: flagsHex(OEVENT) })
const worn = makeObjectInstance({ _id: 'o-worn', name: '갑옷', equipped: true, slot: 0 })

function vaultOf(items: readonly ObjectInstance[], created = false): BankVault {
  return { bankAccountId: BANK_ID, created, items }
}

/** 보관 집합 n개 — 은행 소유 채움 물건. */
function filler(n: number): ObjectInstance[] {
  return Array.from({ length: n }, (_, i) =>
    makeObjectInstance({ _id: `v-${String(i)}`, owner: { type: 'bank', id: BANK_ID } }),
  )
}

function setup(options: { inventory?: ObjectInstance[]; flags?: Record<string, string> } = {}) {
  const registry = createLiveCharacterRegistry()
  registry.register({
    character: makeCharacter({ _id: CHAR_ID, gold: 1000 }),
    inventory: options.inventory ?? [sword, shield, worn],
  })
  const register = vi.spyOn(registry, 'register')
  const room = makeRoom({
    roomId: 1027,
    flags: roomFlags(RBANK),
    occupants: new Set([CHAR_ID, OBSERVER_ID, SEER_ID]),
  })
  const tracker = new DirtyTracker()
  const markObjectDirty = vi.fn(createMarkObjectDirty((c, id, s) => tracker.markDirty(c, id, s)))
  const log: { id: string; event: ServerEvent }[] = []
  const sendToCharacter = vi.fn((id: string, e: ServerEvent) => {
    expect(serverEventSchema.safeParse(e).success).toBe(true)
    log.push({ id, event: e })
  })
  const logger = { error: vi.fn() }
  const deps: BankVaultTradeDeps = {
    liveRegistry: registry,
    resolveRoom: (id) => (id === CHAR_ID ? room : undefined),
    sendToCharacter,
    sendToRoom: createRoomBroadcast({ sendToCharacter, logger }),
    resolveCharacterName: (id) => (id === CHAR_ID ? '테스토스' : undefined),
    resolveActorFlags: (id) => options.flags?.[id] ?? '',
    logger,
    markObjectDirty,
  }
  return {
    deps,
    registry,
    register,
    tracker,
    markObjectDirty,
    logger,
    self: () => log.filter(({ id }) => id === CHAR_ID).map(({ event: e }) => e),
    observed: () => log.filter(({ id }) => id !== CHAR_ID),
    log,
    inventoryIds: () => registry.get(CHAR_ID)?.inventory.map((o) => o._id),
  }
}

const scene = { characterId: CHAR_ID, correlationId: 's1' }

function ruleError(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 's1' }
}

describe('applyBankList — 보관물(인자 없음)', () => {
  it('계좌를 막 만들었으면 bank:list{hasAccount:false, items:[]}', () => {
    const h = setup()

    applyBankList(h.deps, scene, vaultOf([], true))

    expect(h.self()).toEqual([{ type: 'bank:list', hasAccount: false, items: [] }])
  })

  it('OHIDDN·OSCENE을 빼고, PDINVI가 없으면 OINVIS도 뺀 이름을 보관함 순서로 싣는다', () => {
    const items = [
      makeObjectInstance({ _id: 'a', name: '장검' }),
      makeObjectInstance({ _id: 'b', name: '숨은검', flags: flagsHex(OHIDDN) }),
      makeObjectInstance({ _id: 'c', name: '배경', flags: flagsHex(OSCENE) }),
      makeObjectInstance({ _id: 'd', name: '유령검', flags: flagsHex(OINVIS) }),
      makeObjectInstance({ _id: 'e', name: '방패' }),
    ]
    const plain = setup()
    applyBankList(plain.deps, scene, vaultOf(items))
    expect(plain.self()).toEqual([{ type: 'bank:list', hasAccount: true, items: ['장검', '방패'] }])

    const seer = setup({ flags: { [CHAR_ID]: F_SET('', PDINVI) } })
    applyBankList(seer.deps, scene, vaultOf(items))
    expect(seer.self()).toEqual([
      { type: 'bank:list', hasAccount: true, items: ['장검', '유령검', '방패'] },
    ])
  })

  it('라이브가 없으면(세션 종료) 보내지 않는다', () => {
    const h = setup()
    h.registry.remove(CHAR_ID)

    applyBankList(h.deps, scene, vaultOf([]))

    expect(h.log).toEqual([])
  })
})

describe('applyStore — 보관물 X 적용', () => {
  it('인벤에서 빼 register 1회, owner를 은행으로 바꾼 문서를 1회 마킹하고 캐릭터는 마킹하지 않는다', () => {
    const h = setup()

    applyStore(h.deps, scene, vaultOf([]), sword._id)

    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.inventoryIds()).toEqual([shield._id, worn._id])
    expect(h.markObjectDirty).toHaveBeenCalledExactlyOnceWith({
      ...sword,
      owner: { type: 'bank', id: BANK_ID },
    })
    expect(h.tracker.peek(OBJECTS, sword._id)?.snapshot).toMatchObject({
      owner: { type: 'bank', id: BANK_ID },
    })
    expect(h.tracker.peek('characters', CHAR_ID)).toBeUndefined()
    expect(h.registry.get(CHAR_ID)?.character.gold).toBe(1000)
  })

  it('본인에게 inventory:removed → bank:result 순서로, 그 뒤 관찰자에게 bank:observed를 보낸다', () => {
    const h = setup()

    applyStore(h.deps, scene, vaultOf([]), sword._id)

    expect(h.log.map(({ id, event: e }) => [id, e.type])).toEqual([
      [CHAR_ID, 'inventory:removed'],
      [CHAR_ID, 'bank:result'],
      [OBSERVER_ID, 'bank:observed'],
      [SEER_ID, 'bank:observed'],
    ])
    expect(h.self()).toEqual([
      { type: 'inventory:removed', ids: [sword._id] },
      { type: 'bank:result', action: 'store', items: ['장검'] },
    ])
    expect(h.observed()[0]?.event).toEqual({
      type: 'bank:observed',
      action: 'store',
      actor: { characterId: CHAR_ID, name: '테스토스' },
      items: ['장검'],
    })
  })

  it('투명 행위자는 PDINVI 관찰자에게만 관찰 통지를 보낸다', () => {
    const h = setup({ flags: { [CHAR_ID]: F_SET('', PINVIS), [SEER_ID]: F_SET('', PDINVI) } })

    applyStore(h.deps, scene, vaultOf([]), sword._id)

    expect(h.observed().map(({ id }) => id)).toEqual([SEER_ID])
  })

  it('보관 집합이 200이면 slot 문구로 거부하고 아무것도 바꾸지 않는다', () => {
    const h = setup()

    applyStore(h.deps, scene, vaultOf(filler(BANK_SLOT_LIMIT)), sword._id)

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.vaultFull)])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.observed()).toEqual([])
  })

  it('보따리는 보따리 문구로 거부한다', () => {
    const h = setup({ inventory: [bag] })

    applyStore(h.deps, scene, vaultOf([]), bag._id)

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.storeContainer)])
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('비동기 단계 중 물건이 인벤에서 사라졌으면 "당신은 그런것을 갖고 있지 않습니다."', () => {
    const h = setup()
    const live = h.registry.get(CHAR_ID)
    if (live === undefined) throw new Error('no live')
    h.registry.register({ ...live, inventory: [shield] })
    h.register.mockClear()

    applyStore(h.deps, scene, vaultOf([]), sword._id)

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.notCarried)])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('그 사이 착용했으면 지목 실패다(미착용만)', () => {
    const h = setup({ inventory: [{ ...sword, equipped: true, slot: 1 }] })

    applyStore(h.deps, scene, vaultOf([]), sword._id)

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.notCarried)])
  })

  it('세션이 끝났으면 아무것도 바꾸거나 보내지 않는다', () => {
    const h = setup()
    h.registry.remove(CHAR_ID)
    h.register.mockClear()

    applyStore(h.deps, scene, vaultOf([]), sword._id)

    expect(h.log).toEqual([])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('저장 스키마를 통과하지 못하는 문서면 상태를 바꾸지 않고 error{internal}을 보낸다', () => {
    const broken = { ...sword, value: -1 }
    const h = setup({ inventory: [broken] })

    applyStore(h.deps, scene, vaultOf([]), broken._id)

    expect(h.self()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 's1' }])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('applyStoreAll — 보관물 모두·모든X 적용', () => {
  it('보관할 물건을 한 번의 register로 빼고 물건마다 owner 교체 마킹, inventory:removed는 물건마다다', () => {
    const h = setup({ inventory: [sword, shield, bag, event, worn] })

    applyStoreAll(h.deps, scene, vaultOf([]))

    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.inventoryIds()).toEqual([bag._id, event._id, worn._id])
    expect(h.markObjectDirty.mock.calls).toEqual([
      [{ ...sword, owner: { type: 'bank', id: BANK_ID } }],
      [{ ...shield, owner: { type: 'bank', id: BANK_ID } }],
    ])
    expect(h.tracker.peek('characters', CHAR_ID)).toBeUndefined()
    expect(h.self()).toEqual([
      { type: 'inventory:removed', ids: [sword._id] },
      { type: 'inventory:removed', ids: [shield._id] },
      { type: 'bank:result', action: 'store', items: ['장검', '방패'], failed: true },
    ])
    expect(h.observed().map(({ event: e }) => e)).toEqual([
      {
        type: 'bank:observed',
        action: 'store',
        actor: { characterId: CHAR_ID, name: '테스토스' },
        items: ['장검', '방패'],
      },
      {
        type: 'bank:observed',
        action: 'store',
        actor: { characterId: CHAR_ID, name: '테스토스' },
        items: ['장검', '방패'],
      },
    ])
  })

  it('실패가 없으면 failed를 싣지 않는다', () => {
    const h = setup({ inventory: [sword] })

    applyStoreAll(h.deps, scene, vaultOf([]))

    expect(h.self().at(-1)).toEqual({ type: 'bank:result', action: 'store', items: ['장검'] })
  })

  it('모든X는 이름으로 거른다', () => {
    const h = setup({ inventory: [sword, shield] })

    applyStoreAll(h.deps, scene, vaultOf([]), '방패')

    expect(h.inventoryIds()).toEqual([sword._id])
    expect(h.self().at(-1)).toEqual({ type: 'bank:result', action: 'store', items: ['방패'] })
  })

  it('남은 slot만큼만 보관하고 나머지는 failed다', () => {
    const h = setup({ inventory: [sword, shield] })

    applyStoreAll(h.deps, scene, vaultOf(filler(BANK_SLOT_LIMIT - 1)))

    expect(h.inventoryIds()).toEqual([shield._id])
    expect(h.self().at(-1)).toEqual({
      type: 'bank:result',
      action: 'store',
      items: ['장검'],
      failed: true,
    })
  })

  it('넣을 것이 없으면 "당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다."이고 무변화다', () => {
    const h = setup({ inventory: [worn] })

    applyStoreAll(h.deps, scene, vaultOf([]))

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.storeAllNothing)])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.observed()).toEqual([])
  })

  it('실패만 있어도 같은 문구다(오라클 bank.c:462-466)', () => {
    const h = setup({ inventory: [bag] })

    applyStoreAll(h.deps, scene, vaultOf([]))

    expect(h.self()).toEqual([ruleError(BANK_MESSAGES.storeAllNothing)])
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('세션이 끝났으면 아무것도 바꾸거나 보내지 않는다', () => {
    const h = setup()
    h.registry.remove(CHAR_ID)
    h.register.mockClear()

    applyStoreAll(h.deps, scene, vaultOf([]))

    expect(h.log).toEqual([])
    expect(h.register).not.toHaveBeenCalled()
  })

  it('한 건이라도 저장 스키마를 통과하지 못하면 아무것도 바꾸지 않고 error{internal}을 보낸다', () => {
    const broken = { ...shield, value: -1 }
    const h = setup({ inventory: [sword, broken] })

    applyStoreAll(h.deps, scene, vaultOf([]))

    expect(h.self()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 's1' }])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })
})
