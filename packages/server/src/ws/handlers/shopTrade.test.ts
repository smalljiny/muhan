import { describe, it, expect, vi } from 'vitest'
import type { Character, ItemInstance, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { OENCHA, ONOFIX } from '../../items/flags.js'
import { purchaseTransition } from '../../items/flagTransitions.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_ISSET, OHIDDN, OPERM2, OPERMT, OTEMPP } from '../../world/hexFlags.js'
import { flagsHex, makeItem, makeRoom, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import {
  applyBuy,
  applyRepair,
  prepareRepair,
  applyRepairBroken,
  applySell,
  type ShopTradeDeps,
} from './shopTrade.js'

/**
 * 상점 상태 변경 — 스펙 §3.5 "더하는 쪽 먼저" 표의 네 행(사·팔아·수리 성공·수리 파손)마다 register와
 * write-behind 마킹 순서, 본인 이벤트 목록을 고정한다(D5 복제·D8 영속). `shop:result`는 S6 핸들러가 덧붙인다.
 */

const NOW = 1_000
const CHAR_ID = 'char-1'
const NEW_ID = '650000000000000000000bbb'
const LOW_ID = '650000000000000000000aaa'
const HIGH_ID = '650000000000000000000ccc'
const SWORD_ID = '650000000000000000000ddd'

type Call =
  | { readonly kind: 'register'; readonly live: LiveCharacter }
  | { readonly kind: 'markObjectDirty'; readonly doc: ObjectInstance }
  | { readonly kind: 'markCharacterDirty'; readonly id: string; readonly character: Character }
  | {
      readonly kind: 'markCharacterDirtyRelocating'
      readonly id: string
      readonly character: Character
    }
  | { readonly kind: 'markObjectDeleted'; readonly id: string }

/** 호출 순서를 한 줄로 기록하는 가짜 deps. */
function fakeDeps() {
  const calls: Call[] = []
  const logger = { error: vi.fn() }
  const deps: ShopTradeDeps = {
    liveRegistry: {
      get: () => undefined,
      list: () => [],
      register: (live) => calls.push({ kind: 'register', live }),
    },
    markObjectDirty: (doc) => calls.push({ kind: 'markObjectDirty', doc }),
    markCharacterDirty: (id, character) =>
      calls.push({ kind: 'markCharacterDirty', id, character }),
    markCharacterDirtyRelocating: (id, character) =>
      calls.push({ kind: 'markCharacterDirtyRelocating', id, character }),
    markObjectDeleted: (id) => calls.push({ kind: 'markObjectDeleted', id }),
    newObjectId: () => NEW_ID,
    logger,
  }
  return { deps, calls, logger }
}

function owned(id: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, name: `물건-${id}`, ...overrides })
}

function makeLive(inventory: ObjectInstance[], gold = 1_000): LiveCharacter {
  return { character: makeCharacter({ _id: CHAR_ID, gold }), inventory }
}

/** 창고 바닥 물건 — 내용물 1개와 OPERM2·OPERMT·OTEMPP·OHIDDN을 가진다. */
function stockItem(overrides: Partial<ItemInstance> = {}): ItemInstance {
  const inner = makeItem('i-inner', '사과', NO_FLAGS, [], { type: 5 })
  return makeItem('i-stock', '장검', flagsHex(OPERM2, OPERMT, OTEMPP, OHIDDN), [inner], {
    type: 5,
    value: 100,
    weight: 5,
    keys: ['검'],
    ...overrides,
  })
}

function kinds(calls: readonly Call[]): string[] {
  return calls.map((call) => call.kind)
}

function registered(calls: readonly Call[]): LiveCharacter {
  const call = calls.find((c) => c.kind === 'register')
  if (call?.kind !== 'register') throw new Error('register 호출 없음')
  return call.live
}

describe('§3.5 사 — applyBuy', () => {
  it('인벤 삽입+금화 차감을 한 번에 register → markObjectDirty(새 문서) → markCharacterDirtyRelocating 순서다', () => {
    const { deps, calls } = fakeDeps()
    const live = makeLive([owned(LOW_ID), owned(HIGH_ID)])

    applyBuy(deps, live, { stockItem: stockItem(), goldAfter: 900 }, NOW)

    expect(kinds(calls)).toEqual(['register', 'markObjectDirty', 'markCharacterDirtyRelocating'])
    expect(kinds(calls)).not.toContain('markCharacterDirty')
    const entry = registered(calls)
    expect(entry.character.gold).toBe(900)
    expect(entry.inventory.map((o) => o._id)).toEqual([LOW_ID, HIGH_ID, NEW_ID])
    expect(calls[1]).toEqual({ kind: 'markObjectDirty', doc: entry.inventory[2] })
    expect(calls[2]).toEqual({
      kind: 'markCharacterDirtyRelocating',
      id: CHAR_ID,
      character: entry.character,
    })
  })

  it('[inventory:added, character:stats]를 돌려준다', () => {
    const { deps, calls } = fakeDeps()
    const live = makeLive([owned(LOW_ID), owned(HIGH_ID)])

    const result = applyBuy(deps, live, { stockItem: stockItem(), goldAfter: 900 }, NOW)

    const entry = registered(calls)
    const doc = entry.inventory[2]
    if (doc === undefined) throw new Error('삽입 문서 없음')
    expect(result).toEqual({
      ok: true,
      events: [
        { type: 'inventory:added', item: toInventoryItemView(doc), index: 2 },
        characterStatsEvent({ ...live.character, gold: 900 }, NOW),
      ],
    })
  })

  it('inventory:added.index는 register한 인벤에서 새 문서의 위치다(이름 순서 중간 삽입)', () => {
    const { deps, calls } = fakeDeps()
    // 이름 순서(가방 < 장검 < 책)로 사이에 든다. _id 순서였다면 맨 앞(0)이다.
    const live = makeLive([owned(HIGH_ID, { name: '가방' }), owned(LOW_ID, { name: '책' })])

    const result = applyBuy(deps, live, { stockItem: stockItem(), goldAfter: 900 }, NOW)

    if (!result.ok) throw new Error('사기 실패')
    const added = result.events[0]
    if (added?.type !== 'inventory:added') throw new Error('inventory:added가 아니다')
    expect(added.index).toBe(1)
    expect(registered(calls).inventory[added.index]?._id).toBe(NEW_ID)
  })

  it('복제본은 내용물이 없고 _id가 새 값이며 OPERM2·OPERMT·OTEMPP가 꺼지고 OHIDDN은 남는다', () => {
    const { deps, calls } = fakeDeps()

    applyBuy(deps, makeLive([]), { stockItem: stockItem(), goldAfter: 900 }, NOW)

    const doc = registered(calls).inventory[0]
    expect(doc?._id).toBe(NEW_ID)
    expect(doc?.contains).toEqual([])
    expect(doc?.owner).toEqual({ type: 'character', id: CHAR_ID })
    expect(doc?.name).toBe('장검')
    const flags = doc?.flags ?? ''
    expect(F_ISSET(flags, OPERM2)).toBe(false)
    expect(F_ISSET(flags, OPERMT)).toBe(false)
    expect(F_ISSET(flags, OTEMPP)).toBe(false)
    expect(F_ISSET(flags, OHIDDN)).toBe(true)
  })

  it('창고 방 items 길이·창고 물건·원 물건의 contains와 원 인벤 배열이 그대로다', () => {
    const { deps } = fakeDeps()
    const item = stockItem()
    const stockRoom = makeRoom({ roomId: 101, items: [item] })
    const originalContains = item.contains
    const inventory = [owned(LOW_ID), owned(HIGH_ID)]
    const live = makeLive(inventory)
    const before = structuredClone(item)

    applyBuy(deps, live, { stockItem: item, goldAfter: 900 }, NOW)

    expect(stockRoom.items).toHaveLength(1)
    expect(stockRoom.items[0]).toBe(item)
    expect(item.contains).toBe(originalContains)
    expect(item.contains).toHaveLength(1)
    expect(item).toEqual(before)
    expect(live.inventory).toBe(inventory)
    expect(inventory.map((o) => o._id)).toEqual([LOW_ID, HIGH_ID])
    expect(live.character.gold).toBe(1_000)
  })

  it('소유 문서 변환이 실패하면 로그 + error{internal}을 돌려주고 상태·마킹이 없다', () => {
    const { deps, calls, logger } = fakeDeps()

    const result = applyBuy(
      deps,
      makeLive([]),
      { stockItem: stockItem({ type: 99 }), goldAfter: 900 },
      NOW,
      'c1',
    )

    expect(result).toEqual({
      ok: false,
      error: {
        type: 'error',
        code: 'internal',
        message: expect.any(String) as string,
        correlationId: 'c1',
      },
    })
    expect(calls).toEqual([])
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it('옵션 없이 변환이 실패하면 방 상점 문구와 source: shop으로 로그를 남긴다(D1a)', () => {
    const { deps, calls, logger } = fakeDeps()
    const item = stockItem({ type: 99 })

    const result = applyBuy(deps, makeLive([]), { stockItem: item, goldAfter: 900 }, NOW, 'c1')

    expect(result).toEqual({
      ok: false,
      error: {
        type: 'error',
        code: 'internal',
        message: '산 물건을 소지품으로 옮길 수 없습니다',
        correlationId: 'c1',
      },
    })
    expect(calls).toEqual([])
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      {
        err: expect.anything() as unknown,
        actorId: CHAR_ID,
        itemInstanceId: item.instanceId,
        source: 'shop',
      },
      '사 소유 문서 변환 실패',
    )
  })

  it('source: merchant이면 몬스터 상점 문구와 source: merchant으로 로그를 남긴다(D1)', () => {
    const shop = fakeDeps()
    const merchant = fakeDeps()
    const item = stockItem({ type: 99 })
    const purchase = { stockItem: item, goldAfter: 900 }

    applyBuy(shop.deps, makeLive([]), purchase, NOW, 'c1')
    const result = applyBuy(merchant.deps, makeLive([]), purchase, NOW, 'c1', {
      source: 'merchant',
    })

    expect(result).toEqual({
      ok: false,
      error: {
        type: 'error',
        code: 'internal',
        message: '산 물건을 소지품으로 옮길 수 없습니다',
        correlationId: 'c1',
      },
    })
    expect(merchant.calls).toEqual([])
    expect(merchant.logger.error).toHaveBeenCalledTimes(1)
    expect(merchant.logger.error).toHaveBeenCalledWith(
      {
        err: expect.anything() as unknown,
        actorId: CHAR_ID,
        itemInstanceId: item.instanceId,
        source: 'merchant',
      },
      '몬스터 상점 구입 소유 문서 변환 실패',
    )
    const shopMessage = shop.logger.error.mock.calls[0]?.[1] as unknown
    const merchantMessage = merchant.logger.error.mock.calls[0]?.[1] as unknown
    expect(merchantMessage).not.toBe(shopMessage)
  })

  it('옵션 transition에 항등 purchaseTransition을 주면 플래그가 그대로고, 옵션 없음은 buyTransition이다', () => {
    const identity = fakeDeps()
    const fallback = fakeDeps()
    const item = stockItem()

    applyBuy(identity.deps, makeLive([]), { stockItem: item, goldAfter: 900 }, NOW, undefined, {
      transition: purchaseTransition,
    })
    applyBuy(fallback.deps, makeLive([]), { stockItem: item, goldAfter: 900 }, NOW)

    const kept = registered(identity.calls).inventory[0]?.flags ?? ''
    for (const flag of [OPERM2, OPERMT, OTEMPP, OHIDDN]) {
      expect(F_ISSET(kept, flag)).toBe(true)
    }
    const cleared = registered(fallback.calls).inventory[0]?.flags ?? ''
    for (const flag of [OPERM2, OPERMT, OTEMPP]) {
      expect(F_ISSET(cleared, flag)).toBe(false)
    }
    expect(F_ISSET(cleared, OHIDDN)).toBe(true)
  })
})

describe('§3.5 팔아 — applySell', () => {
  it('금화 가산+인벤 제거를 한 번에 register → markCharacterDirty → markObjectDeleted 순서다', () => {
    const { deps, calls } = fakeDeps()
    const sword = owned(SWORD_ID)
    const live = makeLive([owned(LOW_ID), sword, owned(HIGH_ID)], 100)

    applySell(deps, live, { object: sword, goldAfter: 150 }, NOW)

    // 팔아는 더하는 쪽(금화)이라 일반 seam 그대로다 — 꼬리 이동은 툼스톤이 맡는다.
    expect(kinds(calls)).toEqual(['register', 'markCharacterDirty', 'markObjectDeleted'])
    expect(kinds(calls)).not.toContain('markCharacterDirtyRelocating')
    const entry = registered(calls)
    expect(entry.character.gold).toBe(150)
    expect(entry.inventory.map((o) => o._id)).toEqual([LOW_ID, HIGH_ID])
    expect(calls[1]).toEqual({
      kind: 'markCharacterDirty',
      id: CHAR_ID,
      character: entry.character,
    })
    expect(calls[2]).toEqual({ kind: 'markObjectDeleted', id: SWORD_ID })
  })

  it('[inventory:removed, character:stats]를 돌려주고 원 인벤 배열·캐릭터는 그대로다', () => {
    const { deps } = fakeDeps()
    const sword = owned(SWORD_ID)
    const inventory = [sword]
    const live = makeLive(inventory, 100)

    const events = applySell(deps, live, { object: sword, goldAfter: 150 }, NOW)

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID] },
      characterStatsEvent({ ...live.character, gold: 150 }, NOW),
    ])
    expect(live.inventory).toBe(inventory)
    expect(inventory).toEqual([sword])
    expect(live.character.gold).toBe(100)
  })
})

describe('§3.5 수리 성공 — prepareRepair → applyRepair', () => {
  const repairedFields = {
    value: 100,
    shotscur: 7,
    shotsmax: 9,
    type: 5,
    wearflag: 0,
    armor: 3,
    pdice: 1,
    adjustment: 0,
    enchanted: false,
  }

  function enchantedSword(): ObjectInstance {
    return owned(SWORD_ID, {
      flags: flagsHex(OENCHA, ONOFIX),
      shotscur: 0,
      shotsmax: 20,
      armor: 5,
      pdice: 3,
      adjustment: 2,
    })
  }

  /** 검증을 통과시킨 뒤 적용한다. 검증이 실패하면 테스트가 잘못 짜인 것이다. */
  function repair(
    deps: ReturnType<typeof fakeDeps>['deps'],
    live: ReturnType<typeof makeLive>,
    outcome: Parameters<typeof prepareRepair>[2],
  ) {
    const checked = prepareRepair(deps.logger, live, outcome)
    if (!checked.ok) throw new Error('수리 검증 실패')
    return applyRepair(deps, live, checked.prepared, NOW)
  }

  it('물건 갱신+금화 차감을 register → markObjectDirty → markCharacterDirtyRelocating 순서다', () => {
    const { deps, calls } = fakeDeps()
    const sword = enchantedSword()
    const live = makeLive([owned(LOW_ID), sword, owned(HIGH_ID)], 100)

    repair(deps, live, { object: sword, goldAfter: 75, downgraded: true, item: repairedFields })

    expect(kinds(calls)).toEqual(['register', 'markObjectDirty', 'markCharacterDirtyRelocating'])
    expect(kinds(calls)).not.toContain('markCharacterDirty')
    const entry = registered(calls)
    expect(entry.character.gold).toBe(75)
    expect(entry.inventory.map((o) => o._id)).toEqual([LOW_ID, SWORD_ID, HIGH_ID])
    const updated = entry.inventory[1]
    expect(calls[1]).toEqual({ kind: 'markObjectDirty', doc: updated })
    expect(calls[2]).toEqual({
      kind: 'markCharacterDirtyRelocating',
      id: CHAR_ID,
      character: entry.character,
    })
  })

  it('shotscur·shotsmax·armor·pdice·adjustment를 바꾸고 하향이면 OENCHA만 끈다', () => {
    const { deps, calls } = fakeDeps()
    const sword = enchantedSword()

    repair(deps, makeLive([sword], 100), {
      object: sword,
      goldAfter: 75,
      downgraded: true,
      item: repairedFields,
    })

    const updated = registered(calls).inventory[0]
    expect(updated).toEqual({
      ...sword,
      shotscur: 7,
      shotsmax: 9,
      armor: 3,
      pdice: 1,
      adjustment: 0,
      flags: flagsHex(ONOFIX),
    })
  })

  it('하향이 아니면 flags를 바꾸지 않는다', () => {
    const { deps, calls } = fakeDeps()
    const sword = enchantedSword()

    repair(deps, makeLive([sword], 100), {
      object: sword,
      goldAfter: 75,
      downgraded: false,
      item: { ...repairedFields, adjustment: 2, enchanted: true },
    })

    expect(registered(calls).inventory[0]?.flags).toBe(sword.flags)
  })

  it('[inventory:updated, character:stats]를 돌려주고 원 물건·원 인벤 배열은 그대로다', () => {
    const { deps, calls } = fakeDeps()
    const sword = enchantedSword()
    const before = structuredClone(sword)
    const inventory = [sword]
    const live = makeLive(inventory, 100)

    const result = repair(deps, live, {
      object: sword,
      goldAfter: 75,
      downgraded: true,
      item: repairedFields,
    })

    const updated = registered(calls).inventory[0]
    if (updated === undefined) throw new Error('갱신 문서 없음')
    expect(result).toEqual([
      { type: 'inventory:updated', items: [toInventoryItemView(updated)] },
      characterStatsEvent({ ...live.character, gold: 75 }, NOW),
    ])
    expect(sword).toEqual(before)
    expect(live.inventory).toBe(inventory)
    expect(inventory[0]).toBe(sword)
    expect(live.character.gold).toBe(100)
  })

  it('prepareRepair — 갱신 문서가 저장 스키마를 통과하지 못하면 로그 + error{internal}이고 등록·마킹이 없다', () => {
    const { deps, calls, logger } = fakeDeps()
    const sword = enchantedSword()

    const result = prepareRepair(
      deps.logger,
      makeLive([sword], 100),
      {
        object: sword,
        goldAfter: 75,
        downgraded: false,
        item: { ...repairedFields, shotsmax: 1.5 },
      },
      'c-1',
    )

    expect(result.ok).toBe(false)
    if (!result.ok)
      expect(result.error).toMatchObject({ type: 'error', code: 'internal', correlationId: 'c-1' })
    expect(calls).toEqual([])
    expect(logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('§3.5 수리 파손 — applyRepairBroken', () => {
  it('인벤 제거만 register(금화 불변) → markObjectDeleted 순서이고 캐릭터 마킹이 없다', () => {
    const { deps, calls } = fakeDeps()
    const sword = owned(SWORD_ID)
    const live = makeLive([owned(LOW_ID), sword], 100)

    applyRepairBroken(deps, live, sword)

    expect(kinds(calls)).toEqual(['register', 'markObjectDeleted'])
    expect(kinds(calls)).not.toContain('markCharacterDirty')
    expect(kinds(calls)).not.toContain('markCharacterDirtyRelocating')
    const entry = registered(calls)
    expect(entry.character).toBe(live.character)
    expect(entry.character.gold).toBe(100)
    expect(entry.inventory.map((o) => o._id)).toEqual([LOW_ID])
    expect(calls[1]).toEqual({ kind: 'markObjectDeleted', id: SWORD_ID })
  })

  it('[inventory:removed]만 돌려주고 원 인벤 배열은 그대로다', () => {
    const { deps } = fakeDeps()
    const sword = owned(SWORD_ID)
    const inventory = [sword]
    const live = makeLive(inventory, 100)

    const events = applyRepairBroken(deps, live, sword)

    expect(events).toEqual([{ type: 'inventory:removed', ids: [SWORD_ID] }])
    expect(live.inventory).toBe(inventory)
    expect(inventory).toEqual([sword])
  })
})
