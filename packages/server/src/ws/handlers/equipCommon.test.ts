import { describe, it, expect, vi } from 'vitest'
import type { ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR, BODY, LEGS } from '../../items/taxonomy.js'
import { setHidden } from '../../character/personalityFlags.js'
import { toInventoryItemView } from '../inventoryView.js'
import { floorInstanceIdOf, toFloorItem } from '../../items/toFloorItem.js'
import {
  applyEquipChange,
  bounceToFloor,
  EQUIP_STATE_INTERNAL_MESSAGE,
  sendEquipObserved,
} from './equipCommon.js'
import { burnObject } from './carriedToFloor.js'
import { roomViewFor } from './itemObservers.js'
import {
  ACTOR_ID,
  NOW,
  OBSERVER_ID,
  receivedBy,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * 착용 상태 변경 공용 조각(스펙 §3.3, D12·D13) — 넘겨받은 라이브 엔트리에서 새 엔트리를 만들어 등록하고, 저장 전
 * 유효 slot·스키마를 검사하고(T-P10), 등록 전투상태를 한 번 재조립하고, 문서마다 저장 마킹한다. 소각 조각은
 * 소지품에서 빼고 툼스톤만 마킹한다(재조립 없음).
 */

const ARMOR_ID = '650000000000000000000b01'
const PANTS_ID = '650000000000000000000b02'

function armor(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: ARMOR_ID,
    name: '갑옷',
    type: ARMOR,
    wearflag: BODY,
    armor: 3,
    shotsmax: 10,
    shotscur: 10,
    ...overrides,
  })
}

function pants(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return armor({ _id: PANTS_ID, name: '바지', wearflag: LEGS, ...overrides })
}

function setup(options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [pants(), armor()], ...options })
  const current = h.registry.get(ACTOR_ID)
  if (current === undefined) throw new Error('행위자 미등록')
  return { ...h, current }
}

describe('applyEquipChange — 유효 착용 변경', () => {
  it('바뀐 문서를 같은 위치에 둔 새 소지품으로 등록하고 inventory:updated를 돌려준다', () => {
    const h = setup()
    const worn = armor({ equipped: true, slot: BODY - 1 })

    const result = applyEquipChange(h.deps, h.current, h.room, [worn], 'c1')

    expect(result).toEqual({
      ok: true,
      updated: { type: 'inventory:updated', items: [toInventoryItemView(worn)] },
    })
    const after = h.registry.get(ACTOR_ID)?.inventory
    expect(after).toEqual([pants(), worn])
    expect(after).not.toBe(h.current.inventory)
    expect(h.current.inventory).toEqual([pants(), armor()])
  })

  it('바뀐 문서마다 objectDirty를 한 번씩 마킹하고 캐릭터 마킹은 없다', () => {
    const h = setup()
    const worn = [pants({ equipped: true, slot: LEGS - 1 }), armor({ equipped: true, slot: 0 })]

    applyEquipChange(h.deps, h.current, h.room, worn, undefined)

    expect(h.marks).toEqual([
      ['objectDirty', PANTS_ID],
      ['objectDirty', ARMOR_ID],
    ])
  })

  it('등록 전투상태를 한 번 다시 조립하고 새 상태는 착용 변경을 반영한다', () => {
    const h = setup()
    const registerSpy = h.seedCombatState()
    const before = h.deps.combatRegistry.get(ACTOR_ID)

    applyEquipChange(h.deps, h.current, h.room, [armor({ equipped: true, slot: 0 })], 'c1')

    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(registerSpy.mock.calls[0]?.[0].armor).not.toBe(before?.armor)
  })

  it('넘겨받은 엔트리의 character를 그대로 등록한다(은신 해제 엔트리 규칙)', () => {
    const h = setup({ character: { hidden: { until: NOW + 10 } } })
    const released = { ...h.current, character: setHidden(h.current.character, null) }

    applyEquipChange(h.deps, released, h.room, [armor({ equipped: true, slot: 0 })], 'c1')

    const after = h.registry.get(ACTOR_ID)
    expect(after?.character.hidden).toBeNull()
    expect(after?.inventory[1]).toMatchObject({ equipped: true, slot: 0 })
  })

  it('탈착 문서(equipped false·slot null)도 저장한다', () => {
    const h = setup({ inventory: [armor({ equipped: true, slot: 0 })] })
    const removed = armor({ equipped: false, slot: null })

    const result = applyEquipChange(h.deps, h.current, h.room, [removed], 'c1')

    expect(result.ok).toBe(true)
    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([removed])
    expect(h.marks).toEqual([['objectDirty', ARMOR_ID]])
  })
})

describe('applyEquipChange — 저장 전 검증 실패(T-P10)', () => {
  it.each<[string, Partial<ObjectInstance>]>([
    ['착용 slot 20', { equipped: true, slot: 20 }],
    ['착용 slot -1', { equipped: true, slot: -1 }],
    ['착용 slot null', { equipped: true, slot: null }],
    ['탈착인데 slot이 남음', { equipped: false, slot: 3 }],
    ['스키마 위반(flags)', { equipped: true, slot: 0, flags: 'zz' }],
  ])('%s 문서는 error{internal}(상관 키 반향)이고 상태·마킹·재조립이 없다', (_label, change) => {
    const h = setup()
    const registerSpy = h.seedCombatState()
    const liveRegister = vi.spyOn(h.registry, 'register')
    const before = h.registry.get(ACTOR_ID)

    const result = applyEquipChange(h.deps, h.current, h.room, [armor(change)], 'c1')

    expect(result).toEqual({
      ok: false,
      error: {
        type: 'error',
        code: 'internal',
        message: EQUIP_STATE_INTERNAL_MESSAGE,
        correlationId: 'c1',
      },
    })
    expect(liveRegister).toHaveBeenCalledTimes(0)
    expect(h.marks).toEqual([])
    expect(registerSpy).toHaveBeenCalledTimes(0)
    expect(h.registry.get(ACTOR_ID)).toBe(before)
    expect(h.deps.logger.error).toHaveBeenCalledTimes(1)
  })

  it('상관 키가 없으면 error에 correlationId 키가 없다', () => {
    const h = setup()

    const result = applyEquipChange(
      h.deps,
      h.current,
      h.room,
      [armor({ equipped: true, slot: 20 })],
      undefined,
    )

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).not.toHaveProperty('correlationId')
  })

  it('소지품에 없는 문서는 저장하지 않는다', () => {
    const h = setup({ inventory: [pants()] })

    const result = applyEquipChange(
      h.deps,
      h.current,
      h.room,
      [armor({ equipped: true, slot: 0 })],
      'c1',
    )

    expect(result.ok).toBe(false)
    expect(h.marks).toEqual([])
  })

  it('하나라도 실패하면 나머지 유효 문서도 저장하지 않는다', () => {
    const h = setup()

    const result = applyEquipChange(
      h.deps,
      h.current,
      h.room,
      [pants({ equipped: true, slot: LEGS - 1 }), armor({ equipped: true, slot: 20 })],
      'c1',
    )

    expect(result.ok).toBe(false)
    expect(h.marks).toEqual([])
    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([pants(), armor()])
  })

  it('바뀐 문서가 없으면 빈 inventory:updated 대신 error{internal}이고 상태·마킹·재조립이 없다', () => {
    const h = setup()
    const registerSpy = h.seedCombatState()
    const liveRegister = vi.spyOn(h.registry, 'register')

    const result = applyEquipChange(h.deps, h.current, h.room, [], 'c1')

    expect(result).toEqual({
      ok: false,
      error: {
        type: 'error',
        code: 'internal',
        message: EQUIP_STATE_INTERNAL_MESSAGE,
        correlationId: 'c1',
      },
    })
    expect(liveRegister).toHaveBeenCalledTimes(0)
    expect(registerSpy).toHaveBeenCalledTimes(0)
    expect(h.marks).toEqual([])
    expect(h.deps.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('burnObject — 소각', () => {
  it('소지품에서 빼 등록하고 objectDeleted 1회, inventory:removed를 돌려주며 재조립하지 않는다', () => {
    const h = setup()
    const registerSpy = h.seedCombatState()

    const removed = burnObject(h.deps, h.current, h.current.inventory[1] as ObjectInstance)

    expect(removed).toEqual({ type: 'inventory:removed', ids: [ARMOR_ID] })
    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([pants()])
    expect(h.marks).toEqual([['objectDeleted', ARMOR_ID]])
    expect(registerSpy).toHaveBeenCalledTimes(0)
  })

  it('넘겨받은 엔트리의 character를 그대로 등록한다', () => {
    const h = setup({ character: { hidden: { until: NOW + 10 } } })
    const released = { ...h.current, character: setHidden(h.current.character, null) }

    burnObject(h.deps, released, released.inventory[1] as ObjectInstance)

    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
  })
})

describe('sendEquipObserved — 관찰 통지', () => {
  it('item:observed에 containerName·amount null과 wearflag를 실어 보낸다(방 뷰 없음)', () => {
    const h = setup()

    sendEquipObserved(
      h.deps,
      h.room,
      ACTOR_ID,
      { action: 'wear', itemNames: ['갑옷'], wearflag: BODY },
      {
        roomView: false,
      },
    )

    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([
      {
        type: 'item:observed',
        actor: { characterId: ACTOR_ID, name: '무한도사' },
        action: 'wear',
        itemNames: ['갑옷'],
        containerName: null,
        amount: null,
        wearflag: BODY,
      },
    ])
  })
})

describe('bounceToFloor — 무장·쥐기 튕김(방 바닥 이동)', () => {
  it('소지품에서 빼고 방 바닥 끝에 drop:<_id> 바닥 아이템을 붙이고 objectDeleted 1회이며 재조립하지 않는다', () => {
    const h = setup()
    const registerSpy = h.seedCombatState()
    const target = h.current.inventory[1] as ObjectInstance

    bounceToFloor(h.deps, h.current, h.room, target, 'wield')

    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([pants()])
    expect(h.room.items.at(-1)).toEqual(toFloorItem(target, floorInstanceIdOf(ARMOR_ID)))
    expect(h.marks).toEqual([['objectDeleted', ARMOR_ID]])
    expect(registerSpy).toHaveBeenCalledTimes(0)
  })

  it('본인 이벤트 inventory:removed → item:bounced{action} → world:room을 돌려준다', () => {
    const h = setup()
    const target = h.current.inventory[1] as ObjectInstance

    const events = bounceToFloor(h.deps, h.current, h.room, target, 'hold')

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [ARMOR_ID] },
      { type: 'item:bounced', action: 'hold', itemName: '갑옷' },
      roomViewFor(h.deps, h.room, ACTOR_ID),
    ])
  })

  it('관찰자는 item:observed{bounce} → world:room을 받는다', () => {
    const h = setup()

    bounceToFloor(h.deps, h.current, h.room, h.current.inventory[1] as ObjectInstance, 'wield')

    const received = receivedBy(h.sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:observed', 'world:room'])
    expect(received[0]).toMatchObject({ action: 'bounce', itemNames: ['갑옷'], wearflag: null })
  })

  it('넘겨받은 엔트리의 character를 그대로 등록한다', () => {
    const h = setup({ character: { hidden: { until: NOW + 10 } } })
    const released = { ...h.current, character: setHidden(h.current.character, null) }

    bounceToFloor(h.deps, released, h.room, released.inventory[1] as ObjectInstance, 'wield')

    expect(h.registry.get(ACTOR_ID)?.character.hidden).toBeNull()
  })
})
