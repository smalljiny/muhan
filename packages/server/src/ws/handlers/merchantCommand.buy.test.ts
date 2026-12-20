import { describe, it, expect, vi } from 'vitest'
import type { ObjectInstance } from 'shared'
import { makeObjectInstance, makeObjectTemplate } from '../../items/objectFixtures.testutil.js'
import { F_SET, MPURIT, OPERM2, OPERMT, OTEMPP, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, makeCreature } from '../../world/roomFixtures.testutil.js'
import { MERCHANT_MESSAGES } from '../merchantGates.js'
import {
  actor,
  ACTOR_NAME,
  DAGGER,
  NEW_OBJECT_ID,
  OBSERVER,
  POTION,
  ruleError,
  seller,
  setupMerchant,
  type MerchantHarness,
} from './merchantCommand.testutil.js'

/**
 * item:merchant 구입(buy) 흐름 — 스펙 §3.2·§3.3(c10:492). 판정 표(6단계) → 새 물건 인스턴스 → 개수·무게
 * (`canCarry(…, 'purchase')`) → 금화(`shopService.purchase`) → applyBuy(항등 전이) → 관찰 통지 → 본인 결과.
 * 은신 해제는 없다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** 미착용 소지품 n개(무게 0). */
function looseItems(count: number): ObjectInstance[] {
  return Array.from({ length: count }, (_, i) =>
    makeObjectInstance({
      _id: `65000000000000000000${i.toString(16).padStart(4, '0')}`,
      name: `잡동사니${i}`,
      weight: 0,
    }),
  )
}

describe('구입 buy — 성공', () => {
  it('[inventory:added, character:stats, merchant:result]를 돌려주고 gold − max(10, value)를 차감한다', () => {
    const h = setupMerchant({ character: { gold: 150 } })

    const events = h.run({ action: 'buy', merchant: '문주', target: '회복약' })

    expect(events.map((e) => e.type)).toEqual([
      'inventory:added',
      'character:stats',
      'merchant:result',
    ])
    expect(events[2]).toEqual({
      type: 'merchant:result',
      merchant: '문주',
      item: '회복약',
      amount: 100,
    })
    expect(h.live().character.gold).toBe(150 - Math.max(10, POTION.value))
  })

  it('저가 물건은 최소 10냥이다', () => {
    const h = setupMerchant({ character: { gold: 30 } })

    const events = h.run({ action: 'buy', merchant: '문주', target: '단검' })

    expect(events[2]).toMatchObject({ type: 'merchant:result', item: '단검', amount: 10 })
    expect(h.live().character.gold).toBe(20)
  })

  it('소지품이 1개 늘고 새 문서는 템플릿 이름·값·flags를 그대로 싣는다(buyTransition 미적용)', () => {
    const flags = flagsHex(OPERM2, OPERMT, OTEMPP)
    const amulet = makeObjectTemplate({ objnum: 10, name: '부적', value: 50, flags })
    const existing = makeObjectInstance({ _id: '650000000000000000000001', name: '돌' })
    const h = setupMerchant({
      character: { gold: 500 },
      inventory: [existing],
      templates: [amulet],
    })

    h.run({ action: 'buy', merchant: '문주', target: '부적' })

    const inventory = h.live().inventory
    expect(inventory).toHaveLength(2)
    const doc = inventory.find((o) => o._id === NEW_OBJECT_ID)
    expect(doc).toMatchObject({
      _id: NEW_OBJECT_ID,
      name: '부적',
      value: 50,
      flags,
      owner: { type: 'character', id: actor.characterId },
      contains: [],
    })
  })

  it('markObjectDirty(새 문서) → markCharacterDirtyRelocating 순서로 마킹한다', () => {
    const h = setupMerchant({ character: { gold: 500 } })

    h.run({ action: 'buy', merchant: '문주', target: '단검' })

    expect(h.marks).toEqual([
      ['objectDirty', NEW_OBJECT_ID],
      ['characterRelocating', actor.characterId],
    ])
  })

  it('같은 방 관찰자에게 merchant:observed{actor, merchant, item, amount}를 보낸다', () => {
    const h = setupMerchant({ character: { gold: 500 } })

    h.run({ action: 'buy', merchant: '문주', target: '회복약' })

    expect(h.observedBy(OBSERVER)).toEqual([
      {
        type: 'merchant:observed',
        actor: { characterId: actor.characterId, name: ACTOR_NAME },
        merchant: '문주',
        item: '회복약',
        amount: 100,
      },
    ])
    expect(h.observedBy(actor.characterId)).toEqual([])
  })

  it('투명 행위자는 감지 못 하는 관찰자에게 알리지 않는다', () => {
    const h = setupMerchant({
      character: { gold: 500 },
      flags: { [actor.characterId]: F_SET('', PINVIS) },
    })

    h.run({ action: 'buy', merchant: '문주', target: '회복약' })

    expect(h.observedBy(OBSERVER)).toEqual([])
  })

  it('금화가 가격과 같으면 산다(strict <)', () => {
    const h = setupMerchant({ character: { gold: 100 } })

    h.run({ action: 'buy', merchant: '문주', target: '회복약' })

    expect(h.live().character.gold).toBe(0)
  })

  it('개수 정확히 150이면 산다(strict >)', () => {
    const h = setupMerchant({ character: { gold: 500 }, inventory: looseItems(150) })

    h.run({ action: 'buy', merchant: '문주', target: '단검' })

    expect(h.live().inventory).toHaveLength(151)
  })

  it('착용품은 개수에 넣지 않는다 — 미착용 150 + 착용 2면 산다(c10:564 count_inv(-1))', () => {
    const wornItems = [0, 1].map((slot) =>
      makeObjectInstance({
        _id: `66000000000000000000000${String(slot)}`,
        name: `갑옷${String(slot)}`,
        weight: 0,
        slot,
        equipped: true,
      }),
    )
    const h = setupMerchant({
      character: { gold: 500 },
      inventory: [...looseItems(150), ...wornItems],
    })

    h.run({ action: 'buy', merchant: '문주', target: '단검' })

    expect(h.live().inventory).toHaveLength(153)
  })

  it('은신을 풀지 않는다(원본 c10 purchase에 PHIDDN 해제 없음)', () => {
    const h = setupMerchant({ character: { gold: 500, hidden: { until: 10_000 } } })

    h.run({ action: 'buy', merchant: '문주', target: '단검' })

    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().character.hidden).toEqual({ until: 10_000 })
  })

  it('몬스터의 carry·방 몬스터 목록은 그대로다(무한 복제)', () => {
    const merchant = seller()
    const h = setupMerchant({ character: { gold: 500 }, creatures: [merchant] })
    const carryBefore = [...(merchant.carry ?? [])]

    h.run({ action: 'buy', merchant: '문주', target: '단검' })

    expect(merchant.carry).toEqual(carryBefore)
    expect(h.room.creatures).toEqual([merchant])
  })
})

/** 거부 뒤 상태 불변 — 금화·소지품·dirty 마킹·관찰 통지. */
function expectUnchanged(h: MerchantHarness, gold: number, inventoryLength: number): void {
  expect(h.live().character.gold).toBe(gold)
  expect(h.live().inventory).toHaveLength(inventoryLength)
  expect(h.marks).toEqual([])
  expect(h.markObjectDirty).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.observedBy(OBSERVER)).toEqual([])
  expect(h.sendToCharacter).not.toHaveBeenCalled()
}

describe('구입 buy — 거부(8단계, 각 단계는 앞 단계를 모두 통과)', () => {
  const GOLD = 500

  it('1. 몬스터 인자 없음 → "무엇을 구입하시려구요?"', () => {
    const h = setupMerchant({ character: { gold: GOLD } })

    expect(h.run({ action: 'buy' })).toEqual([ruleError(MERCHANT_MESSAGES.buyWhat)])
    expectUnchanged(h, GOLD, 0)
  })

  it('2. 물건 인자 없음 → 사용법', () => {
    const h = setupMerchant({ character: { gold: GOLD } })

    expect(h.run({ action: 'buy', merchant: '문주' })).toEqual([
      ruleError(MERCHANT_MESSAGES.buyUsage),
    ])
    expectUnchanged(h, GOLD, 0)
  })

  it('3. 몬스터 미해석 → "그것은 여기 없습니다."', () => {
    const h = setupMerchant({ character: { gold: GOLD } })

    expect(h.run({ action: 'buy', merchant: '없는놈', target: '단검' })).toEqual([
      ruleError(MERCHANT_MESSAGES.buyNotHere),
    ])
    expectUnchanged(h, GOLD, 0)
  })

  it('4. MPURIT 아님 → "당신은 {m}에게서 물건을 구입할 수 없습니다."', () => {
    const h = setupMerchant({
      character: { gold: GOLD },
      creatures: [makeCreature('crt-3', '문지기', { carry: [10] })],
    })

    expect(h.run({ action: 'buy', merchant: '문지기', target: '단검' })).toEqual([
      ruleError(MERCHANT_MESSAGES.buyNotMerchant('문지기')),
    ])
    expectUnchanged(h, GOLD, 0)
  })

  it('5. 판매 항목 없음 → "{M}은(는) 팔 물건을 갖고 있지 않습니다."', () => {
    const h = setupMerchant({
      character: { gold: GOLD },
      creatures: [makeCreature('crt-4', '장사꾼', { flags: flagsHex(MPURIT), carry: [0, 0] })],
    })

    expect(h.run({ action: 'buy', merchant: '장사꾼', target: '단검' })).toEqual([
      ruleError(MERCHANT_MESSAGES.buyNoStock('장사꾼')),
    ])
    expectUnchanged(h, GOLD, 0)
  })

  it('6. 물건 미해석 → 몬스터 대사 "미안합니다…"', () => {
    const h = setupMerchant({ character: { gold: GOLD } })

    expect(h.run({ action: 'buy', merchant: '문주', target: '갑옷' })).toEqual([
      ruleError(MERCHANT_MESSAGES.buyNotCarried('문주')),
    ])
    expectUnchanged(h, GOLD, 0)
  })

  it('7a. 개수 > 150 → "당신은 더이상 가질 수 없습니다."', () => {
    const h = setupMerchant({ character: { gold: GOLD }, inventory: looseItems(151) })

    expect(h.run({ action: 'buy', merchant: '문주', target: '단검' })).toEqual([
      ruleError(MERCHANT_MESSAGES.cannotCarry),
    ])
    expectUnchanged(h, GOLD, 151)
  })

  it('7b. 무게 초과 → "당신은 더이상 가질 수 없습니다."', () => {
    const anvil = makeObjectTemplate({ objnum: 10, name: '모루', value: 5, weight: 100_000 })
    const h = setupMerchant({ character: { gold: GOLD }, templates: [anvil] })

    expect(h.run({ action: 'buy', merchant: '문주', target: '모루' })).toEqual([
      ruleError(MERCHANT_MESSAGES.cannotCarry),
    ])
    expectUnchanged(h, GOLD, 0)
  })

  it('7. 개수 초과이면서 금화 부족이면 개수 문구다(원본 순서 개수 → 금화, D4)', () => {
    const h = setupMerchant({ character: { gold: 0 }, inventory: looseItems(151) })

    expect(h.run({ action: 'buy', merchant: '문주', target: '회복약' })).toEqual([
      ruleError(MERCHANT_MESSAGES.cannotCarry),
    ])
    expectUnchanged(h, 0, 151)
  })

  it('8. 금화 부족 → 몬스터 대사 "{amt}냥입니다. 깎아줄순 없습니다."', () => {
    const h = setupMerchant({ character: { gold: 99 } })

    expect(h.run({ action: 'buy', merchant: '문주', target: '회복약' })).toEqual([
      ruleError(MERCHANT_MESSAGES.noGold('문주', 100)),
    ])
    expectUnchanged(h, 99, 0)
  })

  it('8. 저가 물건의 금화 부족 문구는 최소 가격 10냥이다', () => {
    const h = setupMerchant({ character: { gold: 9 } })

    expect(h.run({ action: 'buy', merchant: '문주', target: '단검' })).toEqual([
      ruleError(MERCHANT_MESSAGES.noGold('문주', 10)),
    ])
    expectUnchanged(h, 9, 0)
  })

  it('규칙 함수 입력 오류(원문 없는 사유)는 로그 + error{internal}이고 상태를 바꾸지 않는다', () => {
    const broken = makeObjectTemplate({ objnum: 10, name: '깨진값', value: -5 })
    const h = setupMerchant({ character: { gold: GOLD }, templates: [broken] })

    const events = h.run({ action: 'buy', merchant: '문주', target: '깨진값' })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'm1' })
    expect(h.logger.error).toHaveBeenCalled()
    expectUnchanged(h, GOLD, 0)
  })
})

describe('구입 buy — 템플릿', () => {
  it('판매 목록 순서가 아닌 이름 서수로 고른다', () => {
    const potion2 = makeObjectTemplate({ objnum: 30, name: '회복약', value: 200 })
    const h = setupMerchant({
      character: { gold: 500 },
      creatures: [seller({ carry: [20, 30] })],
      templates: [DAGGER, POTION, potion2],
    })

    const events = h.run({ action: 'buy', merchant: '문주', target: '회복약', ordinal: 2 })

    expect(events[2]).toMatchObject({ type: 'merchant:result', amount: 200 })
  })
})

describe('구입 buy — 소유 문서 변환 실패 로그(G1)', () => {
  it('변환이 실패하면 source: merchant·몬스터 상점 문구로 로그하고 error{internal}이며 상태를 바꾸지 않는다', () => {
    const GOLD = 500
    const cursed = makeObjectTemplate({ objnum: 10, name: '저주물', value: 50, type: 99 })
    const h = setupMerchant({ character: { gold: GOLD }, templates: [cursed] })

    const events = h.run({ action: 'buy', merchant: '문주', target: '저주물' })

    expect(events).toEqual([
      {
        type: 'error',
        code: 'internal',
        message: '산 물건을 소지품으로 옮길 수 없습니다',
        correlationId: 'm1',
      },
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'merchant', actorId: actor.characterId }),
      '몬스터 상점 구입 소유 문서 변환 실패',
    )
    expectUnchanged(h, GOLD, 0)
  })
})
