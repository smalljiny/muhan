import { describe, it, expect } from 'vitest'
import { inventoryItemViewSchema, type ObjectInstance } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { OINVIS } from '../world/hexFlags.js'
import { OEVENT, ONEWEV } from '../items/flags.js'
import {
  ARMOR,
  BODY,
  FACE,
  HELD,
  KEY,
  LIGHTSOURCE,
  POTION,
  SCROLL,
  SHARP,
  WAND,
  WIELD,
} from '../items/taxonomy.js'
import { toInventoryItemView, toInventoryItemViews } from './inventoryView.js'

/**
 * 소유 문서 1건 → `InventoryItemView` 투영(spec §3.5). `inventory:added`와 스냅샷이 같은 투영을 쓴다.
 */
describe('toInventoryItemView', () => {
  it('id·name·equipped·slot만 싣는다', () => {
    const doc = makeObjectInstance({ _id: 'obj-7', name: '장검', equipped: true, slot: 3 })

    expect(toInventoryItemView(doc)).toEqual({ id: 'obj-7', name: '장검', equipped: true, slot: 3 })
  })

  it('미착용 문서는 slot null을 그대로 싣는다', () => {
    const doc = makeObjectInstance({ _id: 'obj-8', name: '단검' })

    expect(toInventoryItemView(doc)).toEqual({
      id: 'obj-8',
      name: '단검',
      equipped: false,
      slot: null,
    })
  })

  it('adjustment 등 다른 속성은 새지 않고 스키마(strict)를 통과한다(D8)', () => {
    const doc = makeObjectInstance({ _id: 'obj-9', adjustment: 3 })

    const view = toInventoryItemView(doc)

    expect(inventoryItemViewSchema.safeParse(view).success).toBe(true)
    expect(view).not.toHaveProperty('adjustment')
  })
})

/**
 * 종류별 사용 동사(v29, #205 T12.2) — 물약 drink·두루마리 read·막대 zap만 싣고, 그 밖의 종류는 필드를 생략한다.
 */
describe('toInventoryItemView useVerb', () => {
  it.each([
    [POTION, 'drink'],
    [SCROLL, 'read'],
    [WAND, 'zap'],
  ] as const)('type %i는 useVerb %s를 싣고 스키마를 통과한다', (type, useVerb) => {
    const view = toInventoryItemView(makeObjectInstance({ _id: 'obj-u', name: '회복단', type }))

    expect(view).toEqual({ id: 'obj-u', name: '회복단', equipped: false, slot: null, useVerb })
    expect(inventoryItemViewSchema.safeParse(view).success).toBe(true)
  })

  it.each([SHARP, ARMOR, KEY, LIGHTSOURCE])('type %i는 useVerb 필드가 없다', (type) => {
    expect(toInventoryItemView(makeObjectInstance({ type }))).not.toHaveProperty('useVerb')
  })
})

/**
 * 착용 동사(v97, #559) — 그 물건을 착용하는 명령의 종류. 위에서부터 입는 부위는 wear, WIELD는 wield, 사용 동사가 없고
 * 늘 거부되지 않는 HELD는 hold이며 그 밖은 필드를 생략한다. 늘 거부되는 물건은 `holdGate`가 누구에게나 거부하는
 * 이벤트·임무·귀속·주사위 합 100 초과다(command3.c:891-907).
 */
describe('toInventoryItemView equipVerb', () => {
  const BASE_VIEW = { id: 'obj-e', name: '물건', equipped: false, slot: null }

  function viewOf(overrides: Partial<ObjectInstance>) {
    return toInventoryItemView(
      makeObjectInstance({ _id: 'obj-e', name: '물건', type: LIGHTSOURCE, ...overrides }),
    )
  }

  it.each([
    ['입는 부위의 처음(1)', { wearflag: 1 }, { equipVerb: 'wear' }],
    ['입는 부위의 끝(FACE)', { wearflag: FACE }, { equipVerb: 'wear' }],
    ['BODY', { type: ARMOR, wearflag: BODY }, { equipVerb: 'wear' }],
    ['WIELD', { type: SHARP, wearflag: WIELD }, { equipVerb: 'wield' }],
    ['WIELD인 물약', { type: POTION, wearflag: WIELD }, { useVerb: 'drink', equipVerb: 'wield' }],
    [
      'HELD이고 주사위 합 100',
      { wearflag: HELD, ndice: 9, sdice: 10, pdice: 10 },
      { equipVerb: 'hold' },
    ],
    [
      '착용한 갑옷',
      { type: ARMOR, wearflag: BODY, equipped: true, slot: 0 },
      { equipped: true, slot: 0, equipVerb: 'wear' },
    ],
    ['이벤트 WIELD', { wearflag: WIELD, flags: flagsHex(OEVENT) }, { equipVerb: 'wield' }],
    ['임무 WIELD', { wearflag: WIELD, questnum: 1 }, { equipVerb: 'wield' }],
    ['귀속 WIELD', { wearflag: WIELD, flags: flagsHex(ONEWEV) }, { equipVerb: 'wield' }],
  ] as const)('%s — 착용 동사를 싣고 스키마를 통과한다', (_label, overrides, expected) => {
    const view = viewOf(overrides)

    expect(view).toStrictEqual({ ...BASE_VIEW, ...expected })
    expect(inventoryItemViewSchema.safeParse(view).success).toBe(true)
  })

  // 값이 undefined인 키도 남기지 않는다.
  it.each([
    ['HELD인 물약', { type: POTION, wearflag: HELD }, { useVerb: 'drink' }],
    ['HELD인 두루마리', { type: SCROLL, wearflag: HELD }, { useVerb: 'read' }],
    ['HELD인 막대', { type: WAND, wearflag: HELD }, { useVerb: 'zap' }],
    ['이벤트 HELD', { wearflag: HELD, flags: flagsHex(OEVENT) }, {}],
    ['임무 HELD', { wearflag: HELD, questnum: 1 }, {}],
    ['귀속 HELD', { wearflag: HELD, flags: flagsHex(ONEWEV) }, {}],
    ['HELD이고 주사위 합 101', { wearflag: HELD, ndice: 9, sdice: 10, pdice: 11 }, {}],
    ['wearflag 0', { wearflag: 0 }, {}],
    ['wearflag 21', { wearflag: 21 }, {}],
  ] as const)('%s — equipVerb 필드가 없다', (_label, overrides, expected) => {
    const view = viewOf(overrides)

    expect(view).toStrictEqual({ ...BASE_VIEW, ...expected })
    expect(Object.hasOwn(view, 'equipVerb')).toBe(false)
  })
})

/**
 * 라이브 인벤 전체 → 스냅샷 `items` 투영(spec §3.5, D14). 착용품을 포함한 전체를 입력 순서대로 싣고
 * OINVIS를 거르지 않는다.
 */
describe('toInventoryItemViews', () => {
  it('빈 인벤은 빈 배열이다', () => {
    expect(toInventoryItemViews([])).toEqual([])
  })

  it('착용품을 포함한 전체를 입력 순서대로 싣는다', () => {
    const inventory = [
      makeObjectInstance({ _id: 'obj-b', name: '방패', equipped: true, slot: 5 }),
      makeObjectInstance({ _id: 'obj-a', name: '단검' }),
      makeObjectInstance({ _id: 'obj-c', name: '단검' }),
    ]

    expect(toInventoryItemViews(inventory)).toEqual([
      { id: 'obj-b', name: '방패', equipped: true, slot: 5 },
      { id: 'obj-a', name: '단검', equipped: false, slot: null },
      { id: 'obj-c', name: '단검', equipped: false, slot: null },
    ])
  })

  it('OINVIS 아이템도 거르지 않는다(D14)', () => {
    const inventory = [
      makeObjectInstance({ _id: 'obj-i', name: '투명망토', flags: flagsHex(OINVIS) }),
    ]

    expect(toInventoryItemViews(inventory)).toEqual([
      { id: 'obj-i', name: '투명망토', equipped: false, slot: null },
    ])
  })
})
