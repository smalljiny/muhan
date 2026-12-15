import { describe, it, expect, vi } from 'vitest'
import { ORENCH, OENCHA } from '../items/flags.js'
import { fromEmbedded, type EmbeddedCreatureSource } from './creatureFactory.js'
import { F_ISSET, F_SET } from './hexFlags.js'
import type { RawItem } from './itemInstance.js'
import { NO_FLAGS } from './roomFixtures.testutil.js'

function rawItem(name: string, overrides: Partial<RawItem> = {}): RawItem {
  return {
    name,
    description: '',
    keys: [name],
    type: 5,
    value: 10,
    weight: 1,
    adjustment: 0,
    shotsmax: 0,
    shotscur: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    armor: 0,
    wearflag: 0,
    magicpower: 0,
    magicrealm: 0,
    special: 0,
    questnum: 0,
    flags: NO_FLAGS,
    contains: [],
    ...overrides,
  }
}

// 방 135 embedded 좀도둑 필드(creatureFactory.test.ts와 같은 값).
const thief: EmbeddedCreatureSource = {
  name: '좀도둑',
  level: 4,
  hpmax: 7,
  mpmax: 0,
  dexterity: 14,
  gold: 80,
  special: 0,
  flags: '0112000000000000',
  armor: 90,
  thaco: 17,
  ndice: 1,
  sdice: 5,
  pdice: 0,
  spells: 'ff00000000000000000000000000000a',
  class: 2,
  intelligence: 18,
  piety: 12,
  experience: 300,
  alignment: -50,
}

const enchantable = rawItem('B', {
  flags: F_SET(NO_FLAGS, ORENCH),
  adjustment: 0,
  pdice: 0,
  value: 100,
})

const source: EmbeddedCreatureSource = {
  ...thief,
  inventory: [rawItem('A', { contains: [rawItem('A1')] }), enchantable],
}

describe('fromEmbedded — 방 파일 소지품', () => {
  it('소지품을 `${몬스터 id}:i<n>`, 중첩을 .<m> id로 싣는다', () => {
    const c = fromEmbedded(source, 135, 0)
    expect(c.inventory.map((i) => i.instanceId)).toEqual(['135:c0:i0', '135:c0:i1'])
    expect(c.inventory[0]?.contains[0]?.instanceId).toBe('135:c0:i0.0')
    expect(c.inventory[0]?.contains[0]?.name).toBe('A1')
  })

  it('굴림·인챈트 없이 저장된 값을 그대로 싣고, 금화 rng만 정확히 1회 부른다', () => {
    const rng = vi.fn((g: number) => g)
    const c = fromEmbedded(source, 135, 0, rng)
    const b = c.inventory[1]
    expect(b?.adjustment).toBe(0)
    expect(b?.pdice).toBe(0)
    expect(b?.value).toBe(100)
    expect(b?.flags).toBe(enchantable.flags)
    expect(F_ISSET(b?.flags ?? NO_FLAGS, OENCHA)).toBe(false)
    expect(rng).toHaveBeenCalledTimes(1)
    expect(rng).toHaveBeenCalledWith(80)
  })

  it('inventory 키가 없는 소스는 빈 소지품이다', () => {
    expect(fromEmbedded(thief, 135, 0).inventory).toEqual([])
  })

  it('같은 소스로 만든 두 인스턴스의 소지품 객체·keys·contains는 서로 다른 참조다', () => {
    const a = fromEmbedded(source, 135, 0)
    const b = fromEmbedded(source, 135, 1)
    expect(b.inventory[0]?.instanceId).toBe('135:c1:i0')
    expect(a.inventory[0]).not.toBe(b.inventory[0])
    expect(a.inventory[0]?.keys).not.toBe(b.inventory[0]?.keys)
    expect(a.inventory[0]?.contains).not.toBe(b.inventory[0]?.contains)
  })
})
