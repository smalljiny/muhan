import { describe, it, expect, vi } from 'vitest'
import { repairCost, sellPrice } from 'shared'
import { MISC, THRUST } from '../../items/taxonomy.js'
import { OINVIS } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { RPAWNS, RREPAI, RSHOPP } from '../../world/roomFlags.js'
import { SHOP_MESSAGES } from '../shopGates.js'
import {
  actor,
  ACTOR_NAME,
  HIDDEN_UNTIL,
  OBSERVER,
  ownedItem,
  ruleError,
  SECOND_ID,
  setupShop,
  stockItem,
  SWORD_ID,
} from './shopCommand.testutil.js'
import { createShopHandler } from './shopCommand.js'

/**
 * item:shop 품목(list)·가치(value) 흐름 — 스펙 §3.3. 품목은 은신 해제·관찰 통지가 없고, 가치는 대상 인자 검사 뒤·
 * 해석 전에 은신을 푼다(c7:312). 판정 순서·문구 자체는 `shopGates.test.ts`가 고정한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

describe('createShopHandler — 공통', () => {
  it('item:shop이 아닌 명령에는 undefined를 돌려준다', () => {
    const h = setupShop()
    const handler = createShopHandler(h.shopDeps)

    expect(handler({ type: 'item:inventory' } as never, actor)).toBeUndefined()
  })

  it('라이브 엔트리가 없으면 error{internal}이다', () => {
    const h = setupShop({ roomBits: [RSHOPP] })
    const handler = createShopHandler({
      ...h.shopDeps,
      liveRegistry: { ...h.liveRegistry, get: () => undefined },
    })

    const result = handler({ type: 'item:shop', action: 'list', id: 's1' }, actor)

    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 's1' })
  })

  it('현재 방이 없으면 error{internal}이다', () => {
    const h = setupShop({ roomBits: [RSHOPP] })
    const handler = createShopHandler({ ...h.shopDeps, resolveRoom: () => undefined })

    const result = handler({ type: 'item:shop', action: 'buy', target: '장검', id: 's1' }, actor)

    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 's1' })
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })
})

describe('품목 list', () => {
  it('창고 바닥 물건을 방 순서대로 이름, 사는 값, 종류로 보여 준다(OINVIS도 원문처럼 싣는다)', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      stock: [
        stockItem('i-1', '장검', { value: 100, type: THRUST }),
        stockItem('i-2', '방패', { value: 37, flags: flagsHex(OINVIS) }),
        stockItem('i-3', '보석', { value: 5, type: MISC }),
      ],
    })

    const events = h.run({ action: 'list' })

    expect(events).toEqual([
      {
        type: 'shop:list',
        items: [
          { name: '장검', price: 100, kind: 'thrust' },
          { name: '방패', price: 37, kind: 'armor' },
          { name: '보석', price: 5, kind: null },
        ],
      },
    ])
  })

  it('target을 무시하고 빈 창고는 빈 목록이다', () => {
    const h = setupShop({ roomBits: [RSHOPP] })

    expect(h.run({ action: 'list', target: '없는물건' })).toEqual([
      { type: 'shop:list', items: [] },
    ])
  })

  it('은신을 풀지 않고 관찰 통지·마킹이 없다', () => {
    const h = setupShop({ roomBits: [RSHOPP], hidden: true, stock: [stockItem('i-1', '장검')] })

    h.run({ action: 'list' })

    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().character.hidden).toEqual({ until: HIDDEN_UNTIL })
    expect(h.observedBy(OBSERVER)).toEqual([])
    expect(h.marks).toEqual([])
  })

  it('상점이 아니면 "여기는 상점이 아닙니다."이고 은신을 풀지 않는다', () => {
    const h = setupShop({ roomBits: [], hidden: true })

    expect(h.run({ action: 'list' })).toEqual([ruleError(SHOP_MESSAGES.notShop)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('창고 방이 없으면 "살 물건이 없습니다."이다', () => {
    const h = setupShop({ roomBits: [RSHOPP], stock: null })

    expect(h.run({ action: 'list' })).toEqual([ruleError(SHOP_MESSAGES.noStock)])
  })
})

describe('가치 value', () => {
  it('전당포(RPAWNS)면 sellPrice(value)와 valueKind pawn을 돌려준다', () => {
    const h = setupShop({ roomBits: [RPAWNS], inventory: [ownedItem({ value: 401 })] })

    const events = h.run({ action: 'value', target: '장검' })

    expect(events).toEqual([
      {
        type: 'shop:result',
        action: 'value',
        item: '장검',
        amount: sellPrice(401),
        valueKind: 'pawn',
        objectId: SWORD_ID,
      },
    ])
    expect(sellPrice(401)).toBe(200)
  })

  it('수리점(RREPAI)이면 repairCost(value)와 valueKind repair를 돌려준다', () => {
    const h = setupShop({ roomBits: [RREPAI], inventory: [ownedItem({ value: 401 })] })

    const events = h.run({ action: 'value', target: '장검' })

    expect(events).toEqual([
      {
        type: 'shop:result',
        action: 'value',
        item: '장검',
        amount: repairCost(401),
        valueKind: 'repair',
        objectId: SWORD_ID,
      },
    ])
    expect(repairCost(401)).toBe(100)
  })

  it('RPAWNS·RREPAI가 함께 있으면 RPAWNS가 우선이다', () => {
    const h = setupShop({ roomBits: [RPAWNS, RREPAI], inventory: [ownedItem({ value: 400 })] })

    const events = h.run({ action: 'value', target: '장검' })

    expect(events).toEqual([
      {
        type: 'shop:result',
        action: 'value',
        item: '장검',
        amount: 200,
        valueKind: 'pawn',
        objectId: SWORD_ID,
      },
    ])
  })

  it('이름이 같은 물건을 번호로 물으면 그 번호 물건의 objectId를 싣는다', () => {
    const second = ownedItem({ _id: SECOND_ID, value: 100 })
    const h = setupShop({ roomBits: [RPAWNS], inventory: [ownedItem(), second] })

    expect(h.run({ action: 'value', target: '장검', ordinal: 2 })).toEqual([
      {
        type: 'shop:result',
        action: 'value',
        item: '장검',
        amount: 50,
        valueKind: 'pawn',
        objectId: SECOND_ID,
      },
    ])
  })

  it('같은 방 관찰자에게 shop:observed{value}를 보내고 상태를 바꾸지 않는다', () => {
    const item = ownedItem()
    const h = setupShop({ roomBits: [RPAWNS], inventory: [item] })

    h.run({ action: 'value', target: '장검' })

    expect(h.observedBy(OBSERVER)).toEqual([
      {
        type: 'shop:observed',
        action: 'value',
        actor: { characterId: actor.characterId, name: ACTOR_NAME },
        item: '장검',
      },
    ])
    expect(h.observedBy(actor.characterId)).toEqual([])
    expect(h.live().inventory).toEqual([item])
    expect(h.marks).toEqual([])
  })

  it('성공하면 은신을 푼다', () => {
    const h = setupShop({ roomBits: [RPAWNS], hidden: true, inventory: [ownedItem()] })

    h.run({ action: 'value', target: '장검' })

    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.live().character.hidden).toBeNull()
  })

  it('전당포·수리점이 아니면 거부하고 은신을 풀지 않는다(해제 전)', () => {
    const h = setupShop({ roomBits: [RSHOPP], hidden: true, inventory: [ownedItem()] })

    expect(h.run({ action: 'value', target: '장검' })).toEqual([
      ruleError(SHOP_MESSAGES.valueNotHere),
    ])
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('대상이 없으면 거부하고 은신을 풀지 않는다(해제 전)', () => {
    const h = setupShop({ roomBits: [RPAWNS], hidden: true })

    expect(h.run({ action: 'value' })).toEqual([ruleError(SHOP_MESSAGES.valueWhat)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('소지품에 없으면 거부하지만 은신은 이미 풀렸다(해제 후)', () => {
    const h = setupShop({ roomBits: [RPAWNS], hidden: true, inventory: [ownedItem()] })

    expect(h.run({ action: 'value', target: '방패' })).toEqual([
      ruleError(SHOP_MESSAGES.notCarried),
    ])
    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.observedBy(OBSERVER)).toEqual([])
  })

  it('착용 중인 물건은 가치를 볼 수 없다(미착용만 해석)', () => {
    const h = setupShop({ roomBits: [RPAWNS], inventory: [ownedItem({ equipped: true })] })

    expect(h.run({ action: 'value', target: '장검' })).toEqual([
      ruleError(SHOP_MESSAGES.notCarried),
    ])
  })
})

describe('가치 value — 물건 id', () => {
  it.each([
    ['이름이 같은 물건이', undefined],
    ['감지하지 못하는 투명한 같은 이름의 물건이', flagsHex(OINVIS)],
  ])('%s 앞에 있어도 고른 물건의 값과 objectId를 돌려준다', (_label, flags) => {
    const first = ownedItem({ value: 1000, ...(flags ? { flags } : {}) })
    const second = ownedItem({ _id: SECOND_ID, value: 100 })
    const h = setupShop({ roomBits: [RPAWNS], inventory: [first, second] })

    expect(h.run({ action: 'value', objectId: SECOND_ID })).toEqual([
      {
        type: 'shop:result',
        action: 'value',
        item: '장검',
        amount: 50,
        valueKind: 'pawn',
        objectId: SECOND_ID,
      },
    ])
  })

  it.each([
    ['착용 중인', SWORD_ID],
    ['없는', SECOND_ID],
  ])('%s id는 거부하지만 은신은 이미 풀렸다', (_label, objectId) => {
    const h = setupShop({
      roomBits: [RPAWNS],
      hidden: true,
      inventory: [ownedItem({ equipped: true })],
    })

    expect(h.run({ action: 'value', objectId })).toEqual([ruleError(SHOP_MESSAGES.notCarried)])
    expect(h.live().character.hidden).toBeNull()
    expect(h.observedBy(OBSERVER)).toEqual([])
  })
})
