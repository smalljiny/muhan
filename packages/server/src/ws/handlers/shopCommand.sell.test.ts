import { describe, it, expect, vi } from 'vitest'
import { seqRng } from '../../combat/dice.testutil.js'
import { toContainedObject } from '../../items/containedConversion.js'
import { ONEWEV } from '../../items/flags.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR, SCROLL } from '../../items/taxonomy.js'
import { OINVIS } from '../../world/hexFlags.js'
import { RPAWNS, RSHOPP } from '../../world/roomFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { SHOP_MESSAGES } from '../shopGates.js'
import {
  actor,
  ACTOR_NAME,
  OBSERVER,
  ownedItem,
  ruleError,
  SECOND_ID,
  setupShop,
  SWORD_ID,
} from './shopCommand.testutil.js'

/**
 * item:shop 팔아(sell) 흐름 — 스펙 §3.3. 판정 전 단계(RPAWNS → 대상) → 은신 해제(c7:244) → 소지품 해석 →
 * shopService.sell(거부 cascade·1/250 두 배) → applySell → 관찰 통지 → 본인 결과.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

describe('팔아 sell — 성공', () => {
  it('[inventory:removed, character:stats, shop:result{sell, amount}]을 돌려주고 물건을 지우며 금화를 더한다', () => {
    const h = setupShop({
      roomBits: [RPAWNS],
      character: { gold: 10 },
      inventory: [ownedItem({ value: 401, type: ARMOR, shotsmax: 8, shotscur: 8 })],
      rng: seqRng([1]),
    })

    const events = h.run({ action: 'sell', target: '장검' })

    expect(events.map((e) => e.type)).toEqual([
      'inventory:removed',
      'character:stats',
      'shop:result',
    ])
    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID] })
    expect(events[2]).toEqual({ type: 'shop:result', action: 'sell', item: '장검', amount: 200 })
    expect(h.live().character.gold).toBe(210)
    expect(h.live().inventory).toEqual([])
    expect(h.marks).toEqual([
      ['character', actor.characterId],
      ['objectDeleted', SWORD_ID],
    ])
  })

  it('rng(1,250)이 9면 두 배를 주고 lucky: true를 싣는다', () => {
    const h = setupShop({
      roomBits: [RPAWNS],
      character: { gold: 0 },
      inventory: [ownedItem({ value: 400 })],
      rng: seqRng([9]),
    })

    const events = h.run({ action: 'sell', target: '장검' })

    expect(events[2]).toEqual({
      type: 'shop:result',
      action: 'sell',
      item: '장검',
      amount: 400,
      lucky: true,
    })
    expect(h.live().character.gold).toBe(400)
    expect(h.rngSpy).toHaveBeenCalledWith(1, 250)
  })

  it('같은 방 관찰자에게 shop:observed{sell}을 보낸다', () => {
    const h = setupShop({ roomBits: [RPAWNS], inventory: [ownedItem()] })

    h.run({ action: 'sell', target: '장검' })

    expect(h.observedBy(OBSERVER)).toEqual([
      {
        type: 'shop:observed',
        action: 'sell',
        actor: { characterId: actor.characterId, name: ACTOR_NAME },
        item: '장검',
      },
    ])
  })

  it('은신을 풀고 해제된 엔트리로 판다(hidden이 되살아나지 않는다)', () => {
    const h = setupShop({ roomBits: [RPAWNS], hidden: true, inventory: [ownedItem()] })

    h.run({ action: 'sell', target: '장검' })

    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.live().character.hidden).toBeNull()
    expect(h.live().inventory).toEqual([])
  })

  it('서수로 두 번째 같은 이름 물건을 판다', () => {
    const first = ownedItem({ _id: '650000000000000000000001' })
    const second = ownedItem({ _id: '650000000000000000000002' })
    const h = setupShop({ roomBits: [RPAWNS], inventory: [first, second] })

    const events = h.run({ action: 'sell', target: '장검', ordinal: 2 })

    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [second._id] })
    expect(h.live().inventory).toEqual([first])
  })
})

describe('팔아 sell — 물건 id', () => {
  it.each([
    ['이름이 같은 물건이', undefined],
    ['감지하지 못하는 투명한 같은 이름의 물건이', flagsHex(OINVIS)],
  ])('%s 앞에 있어도 고른 물건만 팔린다', (_label, flags) => {
    const first = ownedItem({ value: 1000, ...(flags ? { flags } : {}) })
    const second = ownedItem({ _id: SECOND_ID, value: 400 })
    const h = setupShop({
      roomBits: [RPAWNS],
      character: { gold: 10 },
      inventory: [first, second],
      rng: seqRng([1]),
    })

    const events = h.run({ action: 'sell', objectId: SECOND_ID })

    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SECOND_ID] })
    expect(events[2]).toEqual({ type: 'shop:result', action: 'sell', item: '장검', amount: 200 })
    expect(h.live().inventory).toEqual([first])
    expect(h.live().character.gold).toBe(210)
    expect(h.marks).toContainEqual(['objectDeleted', SECOND_ID])
    expect(h.marks).not.toContainEqual(['objectDeleted', SWORD_ID])
  })

  it('감지하지 못하는 투명한 물건도 고르면 팔린다', () => {
    const h = setupShop({
      roomBits: [RPAWNS],
      inventory: [ownedItem({ flags: flagsHex(OINVIS) })],
    })

    expect(h.run({ action: 'sell', objectId: SWORD_ID })[0]).toEqual({
      type: 'inventory:removed',
      ids: [SWORD_ID],
    })
  })

  it.each([
    ['착용 중인', SWORD_ID],
    ['없는', SECOND_ID],
  ])('%s id는 거부하지만 은신은 이미 풀렸다', (_label, objectId) => {
    const item = ownedItem({ equipped: true })
    const h = setupShop({ roomBits: [RPAWNS], hidden: true, inventory: [item] })

    expect(h.run({ action: 'sell', objectId })).toEqual([ruleError(SHOP_MESSAGES.notCarried)])
    expect(h.live().character.hidden).toBeNull()
    expect(h.live().inventory).toEqual([item])
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(h.observedBy(OBSERVER)).toEqual([])
  })
})

describe('팔아 sell — 해제 전 거부', () => {
  it.each([
    ['전당포가 아님', [RSHOPP], '장검', SHOP_MESSAGES.notPawnShop],
    ['대상 없음', [RPAWNS], undefined, SHOP_MESSAGES.sellWhat],
  ] as const)('%s는 은신을 풀지 않는다', (_label, roomBits, target, message) => {
    const h = setupShop({ roomBits, hidden: true, inventory: [ownedItem()] })

    expect(h.run({ action: 'sell', ...(target === undefined ? {} : { target }) })).toEqual([
      ruleError(message),
    ])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().character.hidden).not.toBeNull()
  })
})

describe('팔아 sell — 해제 후 거부(은신은 풀리고 상태는 그대로)', () => {
  it.each([
    ['미해석', ownedItem(), '방패', SHOP_MESSAGES.notCarried],
    ['착용 중', ownedItem({ equipped: true }), '장검', SHOP_MESSAGES.notCarried],
    ['low-value(판매가 < 20)', ownedItem({ value: 39 }), '장검', SHOP_MESSAGES.sellJunk],
    [
      'low-quality(낡은 방어구)',
      ownedItem({ type: ARMOR, shotsmax: 80, shotscur: 10 }),
      '장검',
      SHOP_MESSAGES.sellJunk,
    ],
    ['bound-item(ONEWEV)', ownedItem({ flags: flagsHex(ONEWEV) }), '장검', SHOP_MESSAGES.sellBound],
    [
      'non-empty-container',
      ownedItem({
        contains: [toContainedObject(makeObjectInstance({ _id: '650000000000000000000fff' }))],
      }),
      '장검',
      SHOP_MESSAGES.sellHasContents,
    ],
    [
      'unsellable-type(두루마리)',
      ownedItem({ type: SCROLL }),
      '장검',
      SHOP_MESSAGES.sellScrollPotion,
    ],
  ] as const)('%s', (_label, item, target, message) => {
    const h = setupShop({
      roomBits: [RPAWNS],
      hidden: true,
      character: { gold: 10 },
      inventory: [item],
    })

    expect(h.run({ action: 'sell', target })).toEqual([ruleError(message)])
    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.live().character.hidden).toBeNull()
    expect(h.live().character.gold).toBe(10)
    expect(h.live().inventory).toEqual([item])
    expect(h.marks.filter(([kind]) => kind !== 'character')).toEqual([])
    expect(h.observedBy(OBSERVER)).toEqual([])
  })

  it('거부면 rng를 굴리지 않는다', () => {
    const h = setupShop({ roomBits: [RPAWNS], inventory: [ownedItem({ value: 39 })] })

    h.run({ action: 'sell', target: '장검' })

    expect(h.rngSpy).not.toHaveBeenCalled()
  })
})
