import { describe, it, expect } from 'vitest'
import type { ItemInstance, ObjectProperties } from 'shared'
import { F_ISSET, F_SET, MNRGLD } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { createScriptedMrand } from '../world/scriptedMrand.testutil.js'
import type { CarryRollInput } from '../world/creatureFactory.js'
import { createCarryRoller } from './carryRoll.js'
import { OENCHA, ORENCH } from './flags.js'
import { makeObjectTemplate, makeTemplateIndex } from './objectFixtures.testutil.js'

/**
 * 몬스터 소지품 굴림기 — 오라클 room.c:357-376(perm)·update.c:160-182(random)·creature.c:855-877(소환).
 *
 * 모든 케이스는 스크립트 mrand로 굴림 호출 순서와 인자까지 고정하고, 큐가 남지 않았는지 확인한다.
 */

const SWORD = makeObjectTemplate({
  objnum: 500,
  use_output: '칼날이 웁니다.',
  name: '장검',
  description: '잘 벼린 장검이다.',
  keys: ['장검', '검'],
  type: 2,
  value: 100,
  weight: 12,
  adjustment: 0,
  shotsmax: 10,
  shotscur: 7,
  ndice: 2,
  sdice: 4,
  pdice: 0,
  armor: 1,
  wearflag: 17,
  magicpower: 3,
  magicrealm: 1,
  special: 5,
  questnum: 0,
})
const MAGIC_SWORD = makeObjectTemplate({
  objnum: 501,
  name: '마검',
  flags: F_SET(NO_FLAGS, ORENCH),
  value: 200,
  adjustment: 0,
  pdice: 1,
})
const CURSED_SWORD = makeObjectTemplate({
  objnum: 502,
  name: '저주검',
  flags: F_SET(NO_FLAGS, ORENCH),
  adjustment: 2,
  pdice: 0,
})
const OLD_SWORD = makeObjectTemplate({ objnum: 503, name: '낡은검', adjustment: 2, pdice: 0 })
const BEAD = makeObjectTemplate({ objnum: 504, name: '구슬', value: 15 })
const PEBBLE = makeObjectTemplate({ objnum: 505, name: '조약돌', value: 0 })

const TEMPLATES = makeTemplateIndex([SWORD, MAGIC_SWORD, CURSED_SWORD, OLD_SWORD, BEAD, PEBBLE])

const DEFAULT_CARRY = [500, 0, 0, 0, 0, 0, 0, 0, 0, 0]
const MNRGLD_FLAGS = F_SET(NO_FLAGS, MNRGLD)

/** 첫 슬롯만 objnum으로 채운 carry. */
function firstSlot(objnum: number): number[] {
  return [objnum, 0, 0, 0, 0, 0, 0, 0, 0, 0]
}

/** 큐와 입력 덮어쓰기로 굴림기를 한 번 돌린다. */
function roll(queue: readonly number[], overrides: Partial<CarryRollInput> = {}) {
  const m = createScriptedMrand(queue)
  const roller = createCarryRoller(TEMPLATES, m.rng)
  const items = roller({
    carry: DEFAULT_CARRY,
    creatureFlags: NO_FLAGS,
    creatureInstanceId: '135:c0',
    valueMode: 'fixed',
    ...overrides,
  })
  return { items, m }
}

const ids = (items: readonly ItemInstance[]) => items.map((i) => i.instanceId)

describe('createCarryRoller — 시도 횟수', () => {
  it('횟수 1 → 한 번 시도해 1개', () => {
    const { items, m } = roll([1, 0])
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(ids(items)).toEqual(['135:c0:i0'])
  })

  it('횟수 89 → 한 번 시도', () => {
    const { items, m } = roll([89, 0])
    expect(m.consumed()).toEqual([
      [1, 100, 89],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(items).toHaveLength(1)
  })

  it('횟수 90 → 두 번 시도해 같은 템플릿 2개', () => {
    const { items, m } = roll([90, 0, 0])
    expect(m.consumed()).toEqual([
      [1, 100, 90],
      [0, 9, 0],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(ids(items)).toEqual(['135:c0:i0', '135:c0:i1'])
    expect(items.map((i) => i.name)).toEqual(['장검', '장검'])
  })

  it('횟수 95 → 두 번 시도', () => {
    const { items, m } = roll([95, 0, 0])
    expect(m.consumed()).toEqual([
      [1, 100, 95],
      [0, 9, 0],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(items).toHaveLength(2)
  })

  it('횟수 96 → 세 번 시도해 3개', () => {
    const { items, m } = roll([96, 0, 0, 0])
    expect(m.consumed()).toEqual([
      [1, 100, 96],
      [0, 9, 0],
      [0, 9, 0],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(ids(items)).toEqual(['135:c0:i0', '135:c0:i1', '135:c0:i2'])
  })

  it('횟수 100 → 세 번 시도', () => {
    const { items, m } = roll([100, 0, 0, 0])
    expect(m.consumed()).toEqual([
      [1, 100, 100],
      [0, 9, 0],
      [0, 9, 0],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(items).toHaveLength(3)
  })
})

describe('createCarryRoller — 슬롯 뽑기', () => {
  const mnrgldCarry = [0, 0, 0, 0, 0, 0, 0, 0, 0, 500]

  it('MNRGLD 9 → 50칸 굴림의 마지막 유효 슬롯', () => {
    const { items, m } = roll([1, 9], { creatureFlags: MNRGLD_FLAGS, carry: mnrgldCarry })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 49, 9],
    ])
    expect(m.remaining()).toBe(0)
    expect(items).toHaveLength(1)
  })

  it('MNRGLD 10 → 9 초과라 그 시도를 버린다', () => {
    const { items, m } = roll([1, 10], { creatureFlags: MNRGLD_FLAGS, carry: mnrgldCarry })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 49, 10],
    ])
    expect(m.remaining()).toBe(0)
    expect(items).toEqual([])
  })

  it('MNRGLD 49 → 버린다', () => {
    const { items, m } = roll([1, 49], { creatureFlags: MNRGLD_FLAGS, carry: mnrgldCarry })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 49, 49],
    ])
    expect(m.remaining()).toBe(0)
    expect(items).toEqual([])
  })

  it('빈 슬롯 → 다시 뽑지 않고 빈손', () => {
    const { items, m } = roll([1, 0], { carry: [0, 500, 0, 0, 0, 0, 0, 0, 0, 0] })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(items).toEqual([])
  })

  it('carry 10칸이 모두 0 → 난수는 쓰고 빈손', () => {
    const { items, m } = roll([96, 3, 5, 9], { carry: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })
    expect(m.consumed()).toEqual([
      [1, 100, 96],
      [0, 9, 3],
      [0, 9, 5],
      [0, 9, 9],
    ])
    expect(m.remaining()).toBe(0)
    expect(items).toEqual([])
  })

  it('없는 템플릿 → 그 시도만 빈손, 순번은 실제로 만든 것만 센다', () => {
    const { items, m } = roll([90, 0, 1], { carry: [999, 500, 0, 0, 0, 0, 0, 0, 0, 0] })
    expect(m.consumed()).toEqual([
      [1, 100, 90],
      [0, 9, 0],
      [0, 9, 1],
    ])
    expect(m.remaining()).toBe(0)
    expect(ids(items)).toEqual(['135:c0:i0'])
    expect(items[0]?.name).toBe('장검')
  })
})

describe('createCarryRoller — 인챈트', () => {
  it('ORENCH 아님 → 인챈트 굴림도 MAX도 없다', () => {
    const { items, m } = roll([1, 0], { carry: firstSlot(503) })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(items[0]?.adjustment).toBe(2)
    expect(items[0]?.pdice).toBe(0)
  })

  it('인챈트 미발동이어도 pdice = MAX(pdice, adjustment)', () => {
    const { items, m } = roll([1, 0, 50], { carry: firstSlot(502) })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [1, 100, 50],
    ])
    expect(m.remaining()).toBe(0)
    expect(items[0]?.adjustment).toBe(2)
    expect(items[0]?.pdice).toBe(2)
    expect(F_ISSET(items[0]?.flags ?? NO_FLAGS, OENCHA)).toBe(false)
  })

  it.each([
    [50, 0, 1, false],
    [51, 1, 2, true],
    [90, 1, 2, true],
    [91, 2, 3, true],
    [98, 2, 3, true],
    [99, 3, 4, true],
  ])('인챈트 굴림 %i → adjustment %i, pdice %i, OENCHA %s', (d, adjustment, pdice, enchanted) => {
    const { items, m } = roll([1, 0, d], { carry: firstSlot(501) })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [1, 100, d],
    ])
    expect(m.remaining()).toBe(0)
    expect(items[0]?.adjustment).toBe(adjustment)
    expect(items[0]?.pdice).toBe(pdice)
    expect(F_ISSET(items[0]?.flags ?? NO_FLAGS, OENCHA)).toBe(enchanted)
  })
})

describe('createCarryRoller — 값 변동', () => {
  it('fixed → 값 굴림 없음', () => {
    const { items, m } = roll([1, 0])
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(items[0]?.value).toBe(100)
  })

  it('jitter → mrand(90, 110)', () => {
    const { items, m } = roll([1, 0, 107], { valueMode: 'jitter' })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [90, 110, 107],
    ])
    expect(m.remaining()).toBe(0)
    expect(items[0]?.value).toBe(107)
  })

  it('jitter 정수 나눗셈 → 15는 mrand(13, 16)', () => {
    const { items, m } = roll([1, 0, 16], { carry: firstSlot(504), valueMode: 'jitter' })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [13, 16, 16],
    ])
    expect(m.remaining()).toBe(0)
    expect(items[0]?.value).toBe(16)
  })

  it('jitter 값 0 → mrand(0, 0)', () => {
    const { items, m } = roll([1, 0, 0], { carry: firstSlot(505), valueMode: 'jitter' })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [0, 0, 0],
    ])
    expect(m.remaining()).toBe(0)
    expect(items[0]?.value).toBe(0)
  })
})

describe('createCarryRoller — 굴림 순서', () => {
  it('인챈트 뒤에 값을 굴린다', () => {
    const { items, m } = roll([1, 0, 99, 200], { carry: firstSlot(501), valueMode: 'jitter' })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [1, 100, 99],
      [180, 220, 200],
    ])
    expect(m.remaining()).toBe(0)
    expect(items[0]?.adjustment).toBe(3)
    expect(items[0]?.pdice).toBe(4)
    expect(items[0]?.value).toBe(200)
  })

  it('시도마다 슬롯 → 값 순서로 굴린다', () => {
    const { items, m } = roll([90, 0, 95, 0, 105], { valueMode: 'jitter' })
    expect(m.consumed()).toEqual([
      [1, 100, 90],
      [0, 9, 0],
      [90, 110, 95],
      [0, 9, 0],
      [90, 110, 105],
    ])
    expect(m.remaining()).toBe(0)
    expect(items.map((i) => [i.instanceId, i.value])).toEqual([
      ['135:c0:i0', 95],
      ['135:c0:i1', 105],
    ])
  })
})

describe('createCarryRoller — 템플릿 → 인스턴스', () => {
  /** ObjectProperties 20개 키. */
  const PROPERTY_KEYS: ReadonlyArray<keyof ObjectProperties> = [
    'name',
    'description',
    'keys',
    'type',
    'value',
    'weight',
    'adjustment',
    'shotsmax',
    'shotscur',
    'ndice',
    'sdice',
    'pdice',
    'armor',
    'wearflag',
    'magicpower',
    'magicrealm',
    'special',
    'questnum',
    'flags',
    'use_output',
  ]

  it('굴림이 바꾸지 않은 20개 속성이 템플릿 값과 같다', () => {
    const { items, m } = roll([1, 0])
    expect(m.remaining()).toBe(0)
    const item = items[0] as ItemInstance
    expect(PROPERTY_KEYS).toHaveLength(20)
    for (const key of PROPERTY_KEYS) {
      expect(item[key], key).toEqual(SWORD[key])
    }
  })

  it('shotscur는 템플릿 shotscur(shotsmax 아님), contains는 빈 배열, objnum 키가 없다', () => {
    const { items, m } = roll([1, 0])
    expect(m.remaining()).toBe(0)
    const item = items[0] as ItemInstance
    expect(item.shotscur).toBe(7)
    expect(item.shotsmax).toBe(10)
    expect(item.contains).toEqual([])
    expect(item).not.toHaveProperty('objnum')
    expect(Object.keys(item).sort()).toEqual(
      [...PROPERTY_KEYS, 'instanceId', 'contains'].map(String).sort(),
    )
  })
})

describe('createCarryRoller — 참조 격리', () => {
  it('같은 템플릿에서 만든 두 물건은 keys·contains를 서로, 템플릿과도 공유하지 않는다', () => {
    const { items, m } = roll([90, 0, 0])
    expect(m.remaining()).toBe(0)
    const [a, b] = items as [ItemInstance, ItemInstance]
    expect(a).not.toBe(b)
    expect(a.keys).not.toBe(b.keys)
    expect(a.keys).not.toBe(SWORD.keys)
    expect(b.keys).not.toBe(SWORD.keys)
    expect(a.contains).not.toBe(b.contains)

    a.contains.push(b)
    expect(b.contains).toEqual([])
    expect(SWORD.keys).toEqual(['장검', '검'])
    expect(SWORD).not.toHaveProperty('contains')
  })
})
