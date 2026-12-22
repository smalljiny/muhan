import { describe, it, expect } from 'vitest'
import { F_ISSET, F_SET, OCURSE, OINVIS } from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { toContainedObject } from './containedConversion.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { WIELD_SLOT } from './taxonomy.js'
import { uncurseEquipped } from './uncurse.js'

/**
 * uncurseEquipped — 저주해소의 물건 쪽 효과(magic6.c:259-261·296-298). 착용한 물건의 OCURSE만 끈다.
 */

const CURSED = flagsHex(OCURSE)

const cursedArmor = makeObjectInstance({ _id: 'armor', equipped: true, slot: 0, flags: CURSED })
const cursedWeapon = makeObjectInstance({
  _id: 'weapon',
  equipped: true,
  slot: WIELD_SLOT,
  flags: F_SET(CURSED, OINVIS),
})
const plainWorn = makeObjectInstance({ _id: 'plain', equipped: true, slot: 2 })
const cursedCarried = makeObjectInstance({ _id: 'carried', flags: CURSED })

describe('uncurseEquipped', () => {
  it('착용한 저주품만 저주가 꺼진 새 문서가 되고 나머지는 같은 참조다', () => {
    const inventory = [cursedCarried, cursedArmor, plainWorn, cursedWeapon]
    const result = uncurseEquipped(inventory)

    expect(result.inventory).toHaveLength(4)
    expect(result.inventory[0]).toBe(cursedCarried)
    expect(result.inventory[1]).toEqual({ ...cursedArmor, flags: NO_FLAGS })
    expect(result.inventory[2]).toBe(plainWorn)
    expect(result.inventory[3]).toEqual({ ...cursedWeapon, flags: flagsHex(OINVIS) })
  })

  it('바뀐 문서 목록은 소지품 순서이고 새 소지품의 원소와 같은 참조다', () => {
    const result = uncurseEquipped([cursedArmor, plainWorn, cursedWeapon])

    expect(result.changed.map((doc) => doc._id)).toEqual(['armor', 'weapon'])
    expect(result.changed[0]).toBe(result.inventory[0])
    expect(result.changed[1]).toBe(result.inventory[2])
  })

  it('입력 문서와 배열을 바꾸지 않는다', () => {
    const inventory = Object.freeze([Object.freeze({ ...cursedArmor })])
    uncurseEquipped(inventory)
    expect(F_ISSET(inventory[0]?.flags ?? '', OCURSE)).toBe(true)
  })

  it('착용한 컨테이너 안의 저주품은 그대로다', () => {
    const bag = makeObjectInstance({
      _id: 'bag',
      equipped: true,
      slot: 3,
      contains: [toContainedObject(cursedCarried)],
    })
    const result = uncurseEquipped([bag])

    expect(result.changed).toEqual([])
    expect(result.inventory[0]).toBe(bag)
  })

  it.each([
    ['빈 소지품', []],
    ['저주 없는 착용품과 들고만 있는 저주품', [plainWorn, cursedCarried]],
  ])('바뀐 것이 없으면 목록이 비고 소지품도 같은 참조다 — %s', (_label, inventory) => {
    const result = uncurseEquipped(inventory)
    expect(result.changed).toEqual([])
    expect(result.inventory).toBe(inventory)
  })
})
