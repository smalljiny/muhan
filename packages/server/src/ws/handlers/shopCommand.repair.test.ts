import { describe, it, expect, vi } from 'vitest'
import { seqRng } from '../../combat/dice.testutil.js'
import { OENCHA, ONOFIX } from '../../items/flags.js'
import { ARMOR, BODY, POTION, SHARP } from '../../items/taxonomy.js'
import { F_ISSET, OINVIS } from '../../world/hexFlags.js'
import { RPAWNS, RREPAI } from '../../world/roomFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { toInventoryItemView } from '../inventoryView.js'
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
 * item:shop 수리(repair) 흐름 — 스펙 §3.3·§3.4. 판정 전 단계(대상 → RREPAI → 해석) → 은신 해제(c8:232) → 후 단계
 * (ONOFIX → 무기·방어구 → 아직 멀쩡) → shopService.repair(금화 → broke → 하향 → 내구도) → 관찰 handover →
 * 파손이면 applyRepairBroken·관찰 broken, 아니면 applyRepair → 본인 결과.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

/** 낡은 몸통 갑옷 — 값 400(수리비 100), shotsmax 50·shotscur 2. */
function wornArmor(overrides: Parameters<typeof ownedItem>[0] = {}) {
  return ownedItem({
    type: ARMOR,
    wearflag: BODY,
    armor: 10,
    shotsmax: 50,
    shotscur: 2,
    value: 400,
    ...overrides,
  })
}

function observed(phase: 'handover' | 'broken') {
  return {
    type: 'shop:observed',
    action: 'repair',
    actor: { characterId: actor.characterId, name: ACTOR_NAME },
    item: '장검',
    phase,
  }
}

describe('수리 repair — 성공', () => {
  it('수리비를 차감하고 shotscur를 trunc(shotsmax × rng(5,9) / 10)로 돌린다', () => {
    const h = setupShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [wornArmor()],
      rng: seqRng([50, 7]),
    })

    const events = h.run({ action: 'repair', target: '장검' })

    const repaired = h.live().inventory[0]
    if (repaired === undefined) throw new Error('수리한 물건 없음')
    expect(repaired.shotscur).toBe(35)
    expect(repaired.armor).toBe(10)
    expect(h.live().character.gold).toBe(50)
    expect(events.map((e) => e.type)).toEqual([
      'inventory:updated',
      'character:stats',
      'shop:result',
    ])
    expect(events[0]).toEqual({ type: 'inventory:updated', items: [toInventoryItemView(repaired)] })
    expect(events[2]).toEqual({ type: 'shop:result', action: 'repair', item: '장검', amount: 100 })
    expect(h.marks).toEqual([
      ['objectDirty', SWORD_ID],
      ['characterRelocating', actor.characterId],
    ])
  })

  it('관찰자에게 handover 한 번만 보낸다', () => {
    const h = setupShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [wornArmor()],
      rng: seqRng([50, 7]),
    })

    h.run({ action: 'repair', target: '장검' })

    expect(h.observedBy(OBSERVER)).toEqual([observed('handover')])
  })

  it('인챈트 하향이면 armor·adjustment를 낮추고 OENCHA를 지우며 downgraded: true를 싣는다', () => {
    const h = setupShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [wornArmor({ adjustment: 2, flags: flagsHex(OENCHA) })],
      rng: seqRng([50, 49, 5]),
    })

    const events = h.run({ action: 'repair', target: '장검' })

    const repaired = h.live().inventory[0]
    expect(repaired?.armor).toBe(6)
    expect(repaired?.adjustment).toBe(0)
    expect(repaired?.shotscur).toBe(25)
    expect(F_ISSET(repaired?.flags ?? '', OENCHA)).toBe(false)
    expect(events[2]).toEqual({
      type: 'shop:result',
      action: 'repair',
      item: '장검',
      amount: 100,
      downgraded: true,
    })
  })

  it('하향 굴림이 piety 이하면 하향하지 않고 downgraded를 싣지 않는다', () => {
    const h = setupShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [wornArmor({ adjustment: 2, flags: flagsHex(OENCHA) })],
      rng: seqRng([50, 1, 5]),
    })

    const events = h.run({ action: 'repair', target: '장검' })

    const repaired = h.live().inventory[0]
    expect(repaired?.armor).toBe(10)
    expect(repaired?.adjustment).toBe(2)
    expect(F_ISSET(repaired?.flags ?? '', OENCHA)).toBe(true)
    expect(events[2]).toEqual({ type: 'shop:result', action: 'repair', item: '장검', amount: 100 })
  })

  it('은신을 풀고 해제된 엔트리로 수리한다', () => {
    const h = setupShop({
      roomBits: [RREPAI],
      hidden: true,
      character: { gold: 150 },
      inventory: [wornArmor()],
      rng: seqRng([50, 7]),
    })

    h.run({ action: 'repair', target: '장검' })

    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.live().character.hidden).toBeNull()
    expect(h.live().inventory[0]?.shotscur).toBe(35)
  })
})

describe('수리 repair — 물건 id', () => {
  it.each([
    ['이름이 같은 물건이', undefined],
    ['감지하지 못하는 투명한 같은 이름의 물건이', flagsHex(OINVIS)],
  ])('%s 앞에 있어도 고른 물건만 고친다', (_label, flags) => {
    const first = wornArmor(flags ? { flags } : {})
    const h = setupShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [first, wornArmor({ _id: SECOND_ID })],
      rng: seqRng([50, 7]),
    })

    const events = h.run({ action: 'repair', objectId: SECOND_ID })

    expect(events[2]).toEqual({ type: 'shop:result', action: 'repair', item: '장검', amount: 100 })
    expect(h.live().inventory[0]).toEqual(first)
    expect(h.live().inventory[1]).toMatchObject({ _id: SECOND_ID, shotscur: 35 })
  })

  it('굴림이 나쁘면 고른 물건만 부서진다', () => {
    const first = wornArmor({ shotscur: 0 })
    const h = setupShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [first, wornArmor({ _id: SECOND_ID, shotscur: 0 })],
      rng: seqRng([1]),
    })

    const events = h.run({ action: 'repair', objectId: SECOND_ID })

    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SECOND_ID] })
    expect(h.live().inventory).toEqual([first])
  })

  it.each([
    ['착용 중인', SWORD_ID],
    ['없는', SECOND_ID],
  ])('%s id는 은신을 풀지 않고 거부한다', (_label, objectId) => {
    const item = wornArmor({ equipped: true })
    const h = setupShop({ roomBits: [RREPAI], hidden: true, inventory: [item] })

    expect(h.run({ action: 'repair', objectId })).toEqual([ruleError(SHOP_MESSAGES.notCarried)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().character.hidden).not.toBeNull()
    expect(h.live().inventory).toEqual([item])
  })
})

describe('수리 repair — 파손', () => {
  it('금화가 수리 전과 같고 물건이 인벤에서 빠진다(net 0)', () => {
    const h = setupShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [wornArmor({ shotscur: 0 })],
      rng: seqRng([1]),
    })

    const events = h.run({ action: 'repair', target: '장검' })

    expect(h.live().character.gold).toBe(150)
    expect(h.live().inventory).toEqual([])
    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID] },
      { type: 'shop:result', action: 'repair', item: '장검', amount: 100, broken: true },
    ])
    expect(h.marks).toEqual([['objectDeleted', SWORD_ID]])
  })

  it('관찰자에게 handover 다음 broken을 보낸다', () => {
    const h = setupShop({
      roomBits: [RREPAI],
      character: { gold: 150 },
      inventory: [wornArmor({ shotscur: 0 })],
      rng: seqRng([1]),
    })

    h.run({ action: 'repair', target: '장검' })

    expect(h.observedBy(OBSERVER)).toEqual([observed('handover'), observed('broken')])
  })
})

describe('수리 repair — 저장 문서 검증 실패', () => {
  it('건넴 통지 전에 막아 관찰자에게 아무것도 보내지 않고 금화·물건은 그대로다', () => {
    // 규칙 함수는 weight를 보지 않으므로 굴림까지 가고, 갱신 문서만 저장 스키마(weight 정수)에서 걸린다.
    const item = wornArmor({ weight: 1.5 })
    const h = setupShop({
      roomBits: [RREPAI],
      hidden: true,
      character: { gold: 150 },
      inventory: [item],
      rng: seqRng([50, 7]),
    })

    const events = h.run({ action: 'repair', target: '장검' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 's1' }),
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.observedBy(OBSERVER)).toEqual([])
    expect(h.live().character.gold).toBe(150)
    expect(h.live().inventory).toEqual([item])
    expect(h.marks.filter(([kind]) => kind !== 'character')).toEqual([])
  })
})

describe('수리 repair — 해제 전 거부', () => {
  it.each([
    ['대상 없음(방 검사보다 먼저)', [RPAWNS], undefined, SHOP_MESSAGES.repairWhat],
    ['수리점이 아님', [RPAWNS], '장검', SHOP_MESSAGES.repairNotHere],
    ['미해석', [RREPAI], '방패', SHOP_MESSAGES.notCarried],
  ] as const)('%s는 은신을 풀지 않는다', (_label, roomBits, target, message) => {
    const h = setupShop({ roomBits, hidden: true, inventory: [wornArmor()] })

    expect(h.run({ action: 'repair', ...(target === undefined ? {} : { target }) })).toEqual([
      ruleError(message),
    ])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.live().character.hidden).not.toBeNull()
  })
})

describe('수리 repair — 해제 후 거부(은신은 풀리고 상태는 그대로)', () => {
  it.each([
    ['ONOFIX', wornArmor({ flags: flagsHex(ONOFIX) }), 150, SHOP_MESSAGES.repairNoFix],
    ['무기·방어구 아님', wornArmor({ type: POTION }), 150, SHOP_MESSAGES.repairWrongType],
    ['아직 멀쩡', wornArmor({ type: SHARP, shotscur: 6 }), 150, SHOP_MESSAGES.repairNotWorn],
    ['금화 부족', wornArmor(), 99, SHOP_MESSAGES.repairNoGold],
  ] as const)('%s', (_label, item, gold, message) => {
    const h = setupShop({
      roomBits: [RREPAI],
      hidden: true,
      character: { gold },
      inventory: [item],
    })

    expect(h.run({ action: 'repair', target: '장검' })).toEqual([ruleError(message)])
    expect(h.releaseStealth).toHaveBeenCalledWith(actor.characterId)
    expect(h.live().character.hidden).toBeNull()
    expect(h.live().character.gold).toBe(gold)
    expect(h.live().inventory).toEqual([item])
    expect(h.marks.filter(([kind]) => kind !== 'character')).toEqual([])
    expect(h.observedBy(OBSERVER)).toEqual([])
    expect(h.rngSpy).not.toHaveBeenCalled()
  })

  it('규칙 함수 입력 오류(invalid-input)는 로그 후 error{internal}이다', () => {
    const item = wornArmor({ shotsmax: -1, shotscur: 0 })
    const h = setupShop({ roomBits: [RREPAI], character: { gold: 150 }, inventory: [item] })

    const events = h.run({ action: 'repair', target: '장검' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 's1' }),
    ])
    expect(h.logger.error).toHaveBeenCalled()
    expect(h.live().inventory).toEqual([item])
    expect(h.observedBy(OBSERVER)).toEqual([])
  })
})
