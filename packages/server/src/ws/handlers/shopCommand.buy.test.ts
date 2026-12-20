import { describe, it, expect, vi } from 'vitest'
import type { ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { F_ISSET, OPERM2, OPERMT, OTEMPP } from '../../world/hexFlags.js'
import { RSHOPP } from '../../world/roomFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { SHOP_MESSAGES } from '../shopGates.js'
import {
  actor,
  ACTOR_NAME,
  NEW_OBJECT_ID,
  OBSERVER,
  ruleError,
  setupShop,
  stockItem,
} from './shopCommand.testutil.js'

/**
 * item:shop 사(buy) 흐름 — 스펙 §3.3. 판정 표 → 금화(shopService.buy) → 개수(buyInvCount) → 무게 → 은신 해제(c7:211)
 * → 상태 변경(applyBuy) → 관찰 통지 → 본인 결과. 모든 거부는 은신 해제 전이다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** 미착용 소지품 n개. */
function looseItems(count: number, equipped = false): ObjectInstance[] {
  return Array.from({ length: count }, (_, i) =>
    makeObjectInstance({
      _id: `65000000000000000000${(i + (equipped ? 5000 : 0)).toString(16).padStart(4, '0')}`,
      name: `잡동사니${i}`,
      weight: 0,
      equipped,
    }),
  )
}

describe('사 buy — 성공', () => {
  it('[inventory:added, character:stats, shop:result{buy, amount: 가격}]을 돌려주고 금화를 차감한다', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 150 },
      stock: [stockItem('i-1', '장검', { value: 100 })],
    })

    const events = h.run({ action: 'buy', target: '장검' })

    expect(events.map((e) => e.type)).toEqual(['inventory:added', 'character:stats', 'shop:result'])
    expect(events[2]).toEqual({ type: 'shop:result', action: 'buy', item: '장검', amount: 100 })
    expect(h.live().character.gold).toBe(50)
    expect(h.live().inventory.map((o) => o._id)).toEqual([NEW_OBJECT_ID])
    expect(h.marks).toEqual([
      ['objectDirty', NEW_OBJECT_ID],
      ['characterRelocating', actor.characterId],
    ])
  })

  it('복제본은 내용물이 없고 OPERM2·OPERMT·OTEMPP가 꺼진다', () => {
    const inner = stockItem('i-inner', '사과', { type: 13 })
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 500 },
      stock: [stockItem('i-1', '장검', { flags: flagsHex(OPERM2, OPERMT, OTEMPP) }, [inner])],
    })

    h.run({ action: 'buy', target: '장검' })

    const doc = h.live().inventory[0]
    expect(doc?.contains).toEqual([])
    expect(F_ISSET(doc?.flags ?? '', OPERM2)).toBe(false)
    expect(F_ISSET(doc?.flags ?? '', OPERMT)).toBe(false)
    expect(F_ISSET(doc?.flags ?? '', OTEMPP)).toBe(false)
  })

  it('실제 창고 방(resolveRoomById 반환 노드)의 items 길이·참조와 원 물건 contains가 사 뒤에도 그대로다', () => {
    const inner = stockItem('i-inner', '사과', { type: 13 })
    const sword = stockItem('i-1', '장검', {}, [inner])
    const shield = stockItem('i-2', '방패')
    const h = setupShop({ roomBits: [RSHOPP], character: { gold: 500 }, stock: [sword, shield] })
    const stockRoom = h.stockRoom
    if (stockRoom === undefined) throw new Error('창고 방 없음')
    const itemsBefore = stockRoom.items

    h.run({ action: 'buy', target: '장검' })

    expect(h.shopDeps.resolveRoomById(stockRoom.roomId)).toBe(stockRoom)
    expect(stockRoom.items).toBe(itemsBefore)
    expect(stockRoom.items).toHaveLength(2)
    expect(stockRoom.items[0]).toBe(sword)
    expect(stockRoom.items[1]).toBe(shield)
    expect(sword.contains).toHaveLength(1)
    expect(sword.contains[0]).toBe(inner)
  })

  it('같은 방 관찰자에게 shop:observed{buy}를 보낸다', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 500 },
      stock: [stockItem('i-1', '장검')],
    })

    h.run({ action: 'buy', target: '장검' })

    expect(h.observedBy(OBSERVER)).toEqual([
      {
        type: 'shop:observed',
        action: 'buy',
        actor: { characterId: actor.characterId, name: ACTOR_NAME },
        item: '장검',
      },
    ])
  })

  it('성공하면 은신을 푼다(c7:211)', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      hidden: true,
      character: { gold: 500 },
      stock: [stockItem('i-1', '장검')],
    })

    h.run({ action: 'buy', target: '장검' })

    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.live().character.hidden).toBeNull()
    expect(h.live().inventory).toHaveLength(1)
  })

  it('금화가 가격과 같으면 산다(strict <)', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 100 },
      stock: [stockItem('i-1', '장검', { value: 100 })],
    })

    h.run({ action: 'buy', target: '장검' })

    expect(h.live().character.gold).toBe(0)
  })

  it('개수가 정확히 200이면 산다(strict >)', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 500 },
      inventory: looseItems(200),
      stock: [stockItem('i-1', '장검', { weight: 0 })],
    })

    h.run({ action: 'buy', target: '장검' })

    expect(h.live().inventory).toHaveLength(201)
  })
})

describe('사 buy — 거부(모두 은신 해제 전)', () => {
  it.each([
    ['상점이 아님', { roomBits: [] }, { target: '장검' }, SHOP_MESSAGES.notShop],
    ['대상 없음', {}, {}, SHOP_MESSAGES.buyWhat],
    ['창고 없음', { stock: null }, { target: '장검' }, SHOP_MESSAGES.noStock],
    ['창고 미해석', {}, { target: '도끼' }, SHOP_MESSAGES.notForSale],
  ] as const)('%s', (_label, setup, command, message) => {
    const h = setupShop({
      roomBits: [RSHOPP],
      hidden: true,
      character: { gold: 500 },
      stock: [stockItem('i-1', '장검')],
      ...setup,
    })

    expect(h.run({ action: 'buy', ...command })).toEqual([ruleError(message)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.marks).toEqual([])
  })

  it('금화 부족은 "돈도 없으면서... 외상사절!"이고 은신을 풀지 않는다', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      hidden: true,
      character: { gold: 99 },
      stock: [stockItem('i-1', '장검', { value: 100 })],
    })

    expect(h.run({ action: 'buy', target: '장검' })).toEqual([ruleError(SHOP_MESSAGES.buyNoGold)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().character.gold).toBe(99)
    expect(h.live().inventory).toEqual([])
    expect(h.observedBy(OBSERVER)).toEqual([])
  })

  it('금화 부족이 개수 초과보다 먼저다', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 0 },
      inventory: looseItems(201),
      stock: [stockItem('i-1', '장검', { value: 100 })],
    })

    expect(h.run({ action: 'buy', target: '장검' })).toEqual([ruleError(SHOP_MESSAGES.buyNoGold)])
  })

  it('개수 201(착용 1 + 미착용 200)은 "당신은 더이상 가질 수 없습니다."이고 은신을 풀지 않는다', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      hidden: true,
      character: { gold: 500 },
      inventory: [...looseItems(1, true), ...looseItems(200)],
      stock: [stockItem('i-1', '장검', { weight: 0 })],
    })

    expect(h.run({ action: 'buy', target: '장검' })).toEqual([ruleError(SHOP_MESSAGES.cannotCarry)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().inventory).toHaveLength(201)
  })

  it('무게 초과는 "당신은 더이상 가질 수 없습니다."이고 은신을 풀지 않는다', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      hidden: true,
      character: { gold: 500 },
      stock: [stockItem('i-1', '바위', { weight: 100_000 })],
    })

    expect(h.run({ action: 'buy', target: '바위' })).toEqual([ruleError(SHOP_MESSAGES.cannotCarry)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().character.gold).toBe(500)
    expect(h.marks).toEqual([])
  })

  it('무게는 창고 물건의 내용물을 빼고 잰다(복제본에 내용물이 없다)', () => {
    const heavy = stockItem('i-inner', '바위', { weight: 100_000 })
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 500 },
      stock: [stockItem('i-1', '보따리', { weight: 1 }, [heavy])],
    })

    h.run({ action: 'buy', target: '보따리' })

    expect(h.live().inventory).toHaveLength(1)
  })

  it('규칙 함수 입력 오류(invalid-input)는 로그 후 error{internal}이고 상태가 그대로다', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 500 },
      stock: [stockItem('i-1', '장검', { value: -1 })],
    })

    const events = h.run({ action: 'buy', target: '장검' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 's1' }),
    ])
    expect(h.logger.error).toHaveBeenCalled()
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.marks).toEqual([])
  })

  it('소유 문서 변환이 실패하면 error{internal}이고 관찰 통지·shop:result가 없다', () => {
    const h = setupShop({
      roomBits: [RSHOPP],
      character: { gold: 500 },
      // 저장 스키마 범위 밖 type(0..14)이라 toOwnedObject가 실패한다.
      stock: [stockItem('i-1', '장검', { type: 99 })],
    })

    const events = h.run({ action: 'buy', target: '장검' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 's1' }),
    ])
    expect(h.observedBy(OBSERVER)).toEqual([])
    expect(h.live().character.gold).toBe(500)
  })
})
