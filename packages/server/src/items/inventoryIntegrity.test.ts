import { describe, it, expect } from 'vitest'
import { diagnoseInventory, isSlotted } from './inventoryIntegrity.js'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from './objectFixtures.testutil.js'
import { MAXWEAR } from './taxonomy.js'

/**
 * inventoryIntegrity — 세션 진입 시 아이템 결합 실패 진단(스펙 §3.5 G3).
 *
 * 템플릿 미해석(`unresolved`)과 착용인데 slot 무효(`invalidSlot`)를 독립 판정으로 고르는지,
 * 슬롯 유효성 조건(`isSlotted`)이 2단 스캔과 같은 단일 출처인지를 고정한다.
 */

const KNOWN = 100
const UNKNOWN = 999
const index = makeTemplateIndex([makeObjectTemplate({ objnum: KNOWN })])

describe('isSlotted', () => {
  it('착용이고 slot이 [0, MAXWEAR) 안이면 true', () => {
    expect(isSlotted(makeObjectInstance({ equipped: true, slot: 0 }))).toBe(true)
    expect(isSlotted(makeObjectInstance({ equipped: true, slot: MAXWEAR - 1 }))).toBe(true)
  })

  it('미착용이거나 slot이 null·음수·MAXWEAR 이상이면 false', () => {
    expect(isSlotted(makeObjectInstance({ equipped: false, slot: 3 }))).toBe(false)
    expect(isSlotted(makeObjectInstance({ equipped: true, slot: null }))).toBe(false)
    expect(isSlotted(makeObjectInstance({ equipped: true, slot: -1 }))).toBe(false)
    expect(isSlotted(makeObjectInstance({ equipped: true, slot: MAXWEAR }))).toBe(false)
  })
})

describe('diagnoseInventory', () => {
  it('정상 인벤토리면 두 목록 모두 빈 배열이다', () => {
    const inventory = [
      makeObjectInstance({ _id: 'a', objnum: KNOWN }),
      makeObjectInstance({ _id: 'b', objnum: KNOWN, equipped: true, slot: 5 }),
    ]

    expect(diagnoseInventory(inventory, index)).toEqual({ unresolved: [], invalidSlot: [] })
  })

  it('빈 인벤토리면 두 목록 모두 빈 배열이다', () => {
    expect(diagnoseInventory([], index)).toEqual({ unresolved: [], invalidSlot: [] })
  })

  it('템플릿 미해석 인스턴스 1건을 unresolved로 고른다(동일 참조)', () => {
    const orphan = makeObjectInstance({ _id: 'x', objnum: UNKNOWN })
    const report = diagnoseInventory([makeObjectInstance({ objnum: KNOWN }), orphan], index)

    expect(report.unresolved).toHaveLength(1)
    expect(report.unresolved[0]).toBe(orphan)
    expect(report.invalidSlot).toEqual([])
  })

  it.each([
    ['null', null],
    ['-1', -1],
    ['MAXWEAR', MAXWEAR],
  ])('착용인데 slot이 %s이면 invalidSlot에 1건 들어간다', (_label, slot) => {
    const broken = makeObjectInstance({ _id: 'w', objnum: KNOWN, equipped: true, slot })
    const report = diagnoseInventory([broken], index)

    expect(report.invalidSlot).toEqual([broken])
    expect(report.unresolved).toEqual([])
  })

  it('미착용이면 slot이 무효여도 invalidSlot에 들어가지 않는다', () => {
    const inventory = [
      makeObjectInstance({ objnum: KNOWN, equipped: false, slot: -1 }),
      makeObjectInstance({ objnum: KNOWN, equipped: false, slot: MAXWEAR }),
    ]

    expect(diagnoseInventory(inventory, index).invalidSlot).toEqual([])
  })

  it('한 인스턴스가 두 목록 모두에 들어갈 수 있다(독립 판정)', () => {
    const both = makeObjectInstance({ objnum: UNKNOWN, equipped: true, slot: null })
    const report = diagnoseInventory([both], index)

    expect(report.unresolved).toEqual([both])
    expect(report.invalidSlot).toEqual([both])
  })

  it('입력 순서를 보존하고 입력 배열을 변형하지 않는다', () => {
    const first = makeObjectInstance({ _id: 'u1', objnum: UNKNOWN })
    const ok = makeObjectInstance({ _id: 'ok', objnum: KNOWN })
    const second = makeObjectInstance({ _id: 'u2', objnum: UNKNOWN + 1 })
    const inventory = Object.freeze([first, ok, second])

    const report = diagnoseInventory(inventory, index)

    expect(report.unresolved.map((i) => i._id)).toEqual(['u1', 'u2'])
    expect(inventory).toEqual([first, ok, second])
  })
})
