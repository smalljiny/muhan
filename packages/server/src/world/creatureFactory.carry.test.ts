import { describe, it, expect, vi } from 'vitest'
import { createCarryRoller } from '../items/carryRoll.js'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import {
  fromEmbedded,
  fromTemplate,
  type CarryRoller,
  type CreatureRng,
  type EmbeddedCreatureSource,
  type TemplateCreatureSource,
} from './creatureFactory.js'
import { F_SET, MNRGLD } from './hexFlags.js'
import { NO_FLAGS, makeItem } from './roomFixtures.testutil.js'
import { createScriptedMrand } from './scriptedMrand.testutil.js'
import { createWorldRngs } from './worldRng.js'

/**
 * 템플릿 스폰 소지품 seam — `fromTemplate`이 주입된 굴림기를 소지품 → 금화 순으로 부른다.
 * `carry`가 없는 템플릿이나 굴림기 없는 경로(침공)는 빈손이며 난수를 쓰지 않는다.
 */

const CARRY_500 = [500, 0, 0, 0, 0, 0, 0, 0, 0, 0]
const CARRY_EMPTY = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]

// creatureFactory.test.ts의 좀도둑 필드(금화 게이트가 열리도록 MNRGLD 없는 flags).
const thief: TemplateCreatureSource = {
  name: '좀도둑',
  level: 4,
  hpmax: 7,
  mpmax: 0,
  dexterity: 14,
  gold: 80,
  special: 0,
  flags: NO_FLAGS,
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

const SWORD = makeObjectTemplate({ objnum: 500, name: '장검', value: 100, adjustment: 0, pdice: 0 })
const ITEM_TEMPLATES = makeTemplateIndex([SWORD])

const SPY_ITEM = makeItem('200:c0:i0', '장검')

function index(src: TemplateCreatureSource): ReadonlyMap<number, TemplateCreatureSource> {
  return new Map([[7, src]])
}

describe('fromTemplate — 소지품 굴림 seam', () => {
  it('carry와 옵션이 있으면 굴림기를 1회 부르고 입력 4필드를 그대로 넘긴다', () => {
    const items = [SPY_ITEM]
    const roller = vi.fn<CarryRoller>(() => items)
    const src = { ...thief, carry: CARRY_500 }
    const c = fromTemplate(7, 200, 0, (g) => g, index(src), { roller, valueMode: 'jitter' })
    expect(roller).toHaveBeenCalledTimes(1)
    expect(roller.mock.calls[0]?.[0]).toEqual({
      carry: [500, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      creatureFlags: src.flags,
      creatureInstanceId: '200:c0',
      valueMode: 'jitter',
    })
    expect(c?.inventory).toEqual(items)
  })

  it('carry가 없으면 옵션이 있어도 굴림기를 부르지 않고 빈손이다', () => {
    const roller = vi.fn<CarryRoller>(() => [SPY_ITEM])
    const c = fromTemplate(7, 200, 0, (g) => g, index(thief), { roller, valueMode: 'jitter' })
    expect(roller).not.toHaveBeenCalled()
    expect(c?.inventory).toEqual([])
  })

  it('carry가 없으면 실제 굴림기도 난수를 쓰지 않는다', () => {
    const m = createScriptedMrand([])
    const roller = createCarryRoller(ITEM_TEMPLATES, m.rng)
    const c = fromTemplate(7, 200, 0, (g) => g, index(thief), { roller, valueMode: 'jitter' })
    expect(m.consumed()).toEqual([])
    expect(m.remaining()).toBe(0)
    expect(c?.inventory).toEqual([])
  })

  it('carry가 전부 0이어도 실제 굴림기는 횟수·슬롯을 굴리고 빈손이다', () => {
    const m = createScriptedMrand([1, 7])
    const roller = createCarryRoller(ITEM_TEMPLATES, m.rng)
    const src = { ...thief, carry: CARRY_EMPTY }
    const c = fromTemplate(7, 200, 0, (g) => g, index(src), { roller, valueMode: 'jitter' })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 7],
    ])
    expect(m.remaining()).toBe(0)
    expect(c?.inventory).toEqual([])
  })

  it('옵션이 없으면 carry가 있어도 빈손이다(침공 경로)', () => {
    const c = fromTemplate(7, 200, 0, (g) => g, index({ ...thief, carry: CARRY_500 }))
    expect(c?.inventory).toEqual([])
  })
})

describe('fromTemplate — 굴림 순서(소지품 → 금화)', () => {
  it('굴림기가 금화 rng보다 먼저 불린다', () => {
    const order: string[] = []
    const roller: CarryRoller = () => {
      order.push('carry')
      return []
    }
    const goldRng: CreatureRng = (g) => {
      order.push('gold')
      return g
    }
    fromTemplate(7, 200, 0, goldRng, index({ ...thief, carry: CARRY_500 }), {
      roller,
      valueMode: 'fixed',
    })
    expect(order).toEqual(['carry', 'gold'])
  })

  it('같은 mrand를 공유하면 소지품 굴림 뒤에 금화를 굴린다', () => {
    const m = createScriptedMrand([1, 0, 55])
    const roller = createCarryRoller(ITEM_TEMPLATES, m.rng)
    const { creatureRng } = createWorldRngs(m.rng)
    const src = { ...thief, gold: 100, carry: CARRY_500 }
    const c = fromTemplate(7, 200, 0, creatureRng, index(src), { roller, valueMode: 'fixed' })
    expect(m.consumed()).toEqual([
      [1, 100, 1],
      [0, 9, 0],
      [10, 100, 55],
    ])
    expect(m.remaining()).toBe(0)
    expect(c?.gold).toBe(55)
    expect(c?.inventory).toHaveLength(1)
    expect(c?.inventory[0]?.instanceId).toBe('200:c0:i0')
  })

  it('MNRGLD 템플릿은 굴림기에 MNRGLD flags를 넘기고 금화 rng를 부르지 않는다', () => {
    const roller = vi.fn<CarryRoller>(() => [])
    const goldRng = vi.fn<CreatureRng>((g) => g)
    const src = { ...thief, flags: F_SET(NO_FLAGS, MNRGLD), carry: CARRY_500 }
    const c = fromTemplate(7, 200, 0, goldRng, index(src), { roller, valueMode: 'fixed' })
    expect(roller).toHaveBeenCalledTimes(1)
    expect(roller.mock.calls[0]?.[0].creatureFlags).toBe(src.flags)
    expect(goldRng).not.toHaveBeenCalled()
    expect(c?.gold).toBe(80)
  })
})

/**
 * 판매 목록 `carry` 옮기기(monster-shop-purchase T2.6) — 두 출처 모두 소스 `carry`를 새 배열로
 * `CreatureInstance.carry`에 싣는다. 소스에 없으면 `[]`다. 소지품 굴림과는 별개다.
 */
describe('carry 판매 목록 옮기기', () => {
  const SALE = [600, 599, 0, 0, 0, 0, 0, 0, 0, 0]

  it('fromTemplate은 굴림기 옵션이 있으면 템플릿 carry를 새 배열로 옮긴다', () => {
    const src = { ...thief, carry: SALE }
    const roller = vi.fn<CarryRoller>(() => [])
    const c = fromTemplate(7, 200, 0, (g) => g, index(src), { roller, valueMode: 'fixed' })
    expect(c?.carry).toEqual(SALE)
    expect(c?.carry).not.toBe(src.carry)
  })

  it('fromTemplate은 굴림기 옵션이 없어도 템플릿 carry를 옮긴다(침공 경로)', () => {
    const src = { ...thief, carry: SALE }
    const c = fromTemplate(7, 200, 0, (g) => g, index(src))
    expect(c?.carry).toEqual(SALE)
    expect(c?.inventory).toEqual([])
  })

  it('fromTemplate은 템플릿에 carry가 없으면 빈 배열이다', () => {
    const c = fromTemplate(7, 200, 0, (g) => g, index(thief))
    expect(c?.carry).toEqual([])
  })

  it('fromEmbedded는 소스 carry를 새 배열로 옮긴다', () => {
    const src: EmbeddedCreatureSource = { ...thief, carry: SALE }
    const c = fromEmbedded(src, 3, 0)
    expect(c.carry).toEqual(SALE)
    expect(c.carry).not.toBe(src.carry)
  })

  it('fromEmbedded는 소스에 carry가 없으면 빈 배열이다', () => {
    const c = fromEmbedded(thief, 3, 0)
    expect(c.carry).toEqual([])
  })

  it('같은 소스에서 만든 인스턴스끼리 carry 배열을 공유하지 않는다', () => {
    const tsrc = { ...thief, carry: SALE }
    const t0 = fromTemplate(7, 200, 0, (g) => g, index(tsrc))
    const t1 = fromTemplate(7, 200, 1, (g) => g, index(tsrc))
    expect(t0?.carry).not.toBe(t1?.carry)
    const esrc: EmbeddedCreatureSource = { ...thief, carry: SALE }
    expect(fromEmbedded(esrc, 3, 0).carry).not.toBe(fromEmbedded(esrc, 3, 1).carry)
  })
})
