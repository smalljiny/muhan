import { describe, it, expect } from 'vitest'
import type { ContainedObject, ItemInstance, OwnedObject } from 'shared'
import {
  applyDeathDropToInventory,
  planDeathEquipmentDrop,
  toDeathFloorItems,
} from './deathDrop.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { toContainedObject } from './containedConversion.js'
import { MAXWEAR, WIELD_SLOT } from './taxonomy.js'
import { ONEWEV } from './flags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { F_ISSET, OCURSE, OPERM2, OTEMPP } from '../world/hexFlags.js'

/**
 * deathDrop — 플레이어 사망 장비 낙하 규칙(스펙 §3.1, 오라클 `creature.c:471-497` `die()` PLAYER 분기).
 *
 * (a) 무기 칸(WIELD_SLOT)은 원인과 무관하게 바닥 + temp_perm, (b) 나머지 칸은 몬스터 처치면 소지품으로 내리고
 * 자기 사망(DoT·PvP)이면 바닥으로 간다. RSUVIV 방이면 아무것도 하지 않는다.
 */

/** 입력 불변 검사용 — 객체·배열을 재귀로 얼린다. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

function worn(id: string, slot: number, overrides: Partial<OwnedObject> = {}): OwnedObject {
  return makeObjectInstance({ _id: id, name: id, equipped: true, slot, ...overrides })
}

function carried(id: string, overrides: Partial<OwnedObject> = {}): OwnedObject {
  return makeObjectInstance({ _id: id, name: id, ...overrides })
}

function contained(name: string, contains: ContainedObject[] = []): ContainedObject {
  return toContainedObject(makeObjectInstance({ name, contains }))
}

const ids = (docs: readonly OwnedObject[]): string[] => docs.map((d) => d._id)

/** 무기(19)·몸(0)·머리(1)·비착용 소지품·내용물이 든 착용 컨테이너(5)로 이뤄진 기본 소지품. */
function baseInventory(): OwnedObject[] {
  return [
    carried('pouch-item'),
    worn('head', 1),
    worn('weapon', WIELD_SLOT),
    worn('bag', 5, { contains: [contained('gem', [contained('dust')])] }),
    worn('body', 0),
  ]
}

describe('planDeathEquipmentDrop', () => {
  it('몬스터 처치: 무장 무기는 바닥으로 가고 temp_perm 대상이다', () => {
    const plan = planDeathEquipmentDrop(baseInventory(), 'creature', false)

    expect(ids(plan.toFloor)).toEqual(['weapon'])
    expect([...plan.tempPerm]).toEqual(['weapon'])
  })

  it('몬스터 처치: 나머지 착용품은 소지품으로 내린다', () => {
    const plan = planDeathEquipmentDrop(baseInventory(), 'creature', false)

    expect(ids(plan.unequip)).toEqual(['body', 'head', 'bag'])
  })

  it('DoT 사망: 무기를 포함한 착용품이 모두 바닥으로 가고 temp_perm은 무기뿐이다', () => {
    const plan = planDeathEquipmentDrop(baseInventory(), 'player', false)

    expect(ids(plan.toFloor)).toEqual(['weapon', 'body', 'head', 'bag'])
    expect(plan.unequip).toEqual([])
    expect([...plan.tempPerm]).toEqual(['weapon'])
  })

  it('questnum이 0이 아니거나 ONEWEV·OCURSE인 착용품은 착용한 채 남는다', () => {
    const inventory = [
      worn('quest-weapon', WIELD_SLOT, { questnum: 3 }),
      worn('neg-quest', 0, { questnum: -1 }),
      worn('bound', 1, { flags: flagsHex(ONEWEV) }),
      worn('cursed', 2, { flags: flagsHex(OCURSE) }),
      worn('plain', 3),
    ]

    for (const cause of ['creature', 'player'] as const) {
      const plan = planDeathEquipmentDrop(inventory, cause, false)
      const handled = [...ids(plan.toFloor), ...ids(plan.unequip)]
      expect(handled).toEqual(['plain'])
      expect(plan.tempPerm.size).toBe(0)
    }
  })

  it('OPERM2 무기는 (a)에서 빠지고 (b) 규칙으로 처리된다', () => {
    const inventory = [
      worn('perm-weapon', WIELD_SLOT, { flags: flagsHex(OPERM2) }),
      worn('body', 0),
    ]

    const byCreature = planDeathEquipmentDrop(inventory, 'creature', false)
    expect(byCreature.toFloor).toEqual([])
    expect(ids(byCreature.unequip)).toEqual(['body', 'perm-weapon'])
    expect(byCreature.tempPerm.size).toBe(0)

    const byPlayer = planDeathEquipmentDrop(inventory, 'player', false)
    expect(ids(byPlayer.toFloor)).toEqual(['body', 'perm-weapon'])
    expect(byPlayer.unequip).toEqual([])
    expect(byPlayer.tempPerm.size).toBe(0)
  })

  it('RSUVIV 방이면 빈 계획이다', () => {
    for (const cause of ['creature', 'player'] as const) {
      const plan = planDeathEquipmentDrop(baseInventory(), cause, true)
      expect(plan.toFloor).toEqual([])
      expect(plan.unequip).toEqual([])
      expect(plan.tempPerm.size).toBe(0)
    }
  })

  it('비착용 소지품과 무효 슬롯 착용품은 건드리지 않는다', () => {
    const inventory = [
      carried('loose'),
      carried('loose-slotted', { slot: 0 }),
      worn('null-slot', 0, { slot: null }),
      worn('neg-slot', -1),
      worn('over-slot', MAXWEAR),
    ]

    for (const cause of ['creature', 'player'] as const) {
      const plan = planDeathEquipmentDrop(inventory, cause, false)
      expect(plan.toFloor).toEqual([])
      expect(plan.unequip).toEqual([])
      expect(plan.tempPerm.size).toBe(0)
    }
  })

  it('바닥 순서는 (a) 무기 다음 슬롯 오름차순이다', () => {
    const inventory = [
      worn('ring-b', 7),
      worn('feet', 12),
      worn('weapon', WIELD_SLOT),
      worn('ring-a', 7),
      worn('body', 0),
      worn('held', 18),
    ]

    const plan = planDeathEquipmentDrop(inventory, 'player', false)

    expect(ids(plan.toFloor)).toEqual(['weapon', 'body', 'ring-b', 'ring-a', 'feet', 'held'])
  })
})

describe('toDeathFloorItems', () => {
  /** 바닥 아이템 트리의 모든 노드에서 flags를 모은다. */
  function allFlags(item: ItemInstance): string[] {
    return [item.flags, ...item.contains.flatMap(allFlags)]
  }

  it('temp_perm은 내용물 전체에 OPERM2·OTEMPP를 켠다', () => {
    const weapon = worn('weapon', WIELD_SLOT, {
      contains: [contained('gem', [contained('dust')])],
    })
    const body = worn('body', 0, { contains: [contained('lining')] })
    const plan = planDeathEquipmentDrop([weapon, body], 'player', false)

    const [weaponFloor, bodyFloor] = toDeathFloorItems(plan)

    const weaponFlags = allFlags(weaponFloor!)
    expect(weaponFlags).toHaveLength(3)
    for (const flags of weaponFlags) {
      expect(F_ISSET(flags, OPERM2)).toBe(true)
      expect(F_ISSET(flags, OTEMPP)).toBe(true)
    }
    for (const flags of allFlags(bodyFloor!)) {
      expect(F_ISSET(flags, OPERM2)).toBe(false)
      expect(F_ISSET(flags, OTEMPP)).toBe(false)
    }
  })

  it('바닥 아이템 instanceId는 drop:<_id>이고 소유 필드가 없다', () => {
    const plan = planDeathEquipmentDrop(baseInventory(), 'player', false)

    const floor = toDeathFloorItems(plan)

    expect(floor.map((item) => item.instanceId)).toEqual([
      'drop:weapon',
      'drop:body',
      'drop:head',
      'drop:bag',
    ])
    expect(floor[3]!.contains[0]!.instanceId).toBe('drop:bag:0')
    for (const item of floor) {
      for (const key of ['_id', 'owner', 'slot', 'equipped', 'schemaVersion', 'objnum']) {
        expect(item).not.toHaveProperty(key)
      }
    }
  })
})

describe('applyDeathDropToInventory', () => {
  it('내린 문서는 소지품의 같은 자리에서 equipped:false·slot:null이 된다', () => {
    const inventory = baseInventory()
    const plan = planDeathEquipmentDrop(inventory, 'creature', false)

    const next = applyDeathDropToInventory(inventory, plan)

    expect(ids(next)).toEqual(['pouch-item', 'head', 'bag', 'body'])
    for (const doc of next.slice(1)) {
      expect(doc.equipped).toBe(false)
      expect(doc.slot).toBeNull()
    }
    expect(next[0]).toBe(inventory[0])
    expect(next[2]!.contains).toEqual(inventory[3]!.contains)
  })

  it('입력 소지품과 문서를 변형하지 않는다', () => {
    const inventory = deepFreeze(baseInventory())
    const snapshot = structuredClone(inventory)

    for (const cause of ['creature', 'player'] as const) {
      const plan = planDeathEquipmentDrop(inventory, cause, false)
      toDeathFloorItems(plan)
      applyDeathDropToInventory(inventory, plan)
    }

    expect(inventory).toEqual(snapshot)
  })
})
