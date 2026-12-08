import { describe, it, expect } from 'vitest'
import { diagnoseInventory, isSlotted } from './inventoryIntegrity.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { MAXWEAR } from './taxonomy.js'

/**
 * inventoryIntegrity — 세션 진입 시 아이템 결합 실패 진단(스펙 §3.5 G3).
 *
 * 착용인데 slot 무효(`invalidSlot`)를 고르는지, 슬롯 유효성 조건(`isSlotted`)이 2단 스캔과 같은
 * 단일 출처인지를 고정한다. 템플릿 미해석은 저장소 읽기 경계가 걸러 여기서 진단하지 않는다.
 */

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
  it('정상 인벤토리면 invalidSlot이 빈 배열이다', () => {
    const inventory = [
      makeObjectInstance({ _id: 'a' }),
      makeObjectInstance({ _id: 'b', equipped: true, slot: 5 }),
    ]

    expect(diagnoseInventory(inventory)).toEqual({ invalidSlot: [] })
  })

  it('빈 인벤토리면 invalidSlot이 빈 배열이다', () => {
    expect(diagnoseInventory([])).toEqual({ invalidSlot: [] })
  })

  it('템플릿 번호가 어떤 값이든 미해석 진단을 내지 않는다(자기기술 인스턴스)', () => {
    const report = diagnoseInventory([makeObjectInstance({ objnum: 999_999 })])

    expect(report).toEqual({ invalidSlot: [] })
    expect(report).not.toHaveProperty('unresolved')
  })

  it.each([
    ['null', null],
    ['-1', -1],
    ['MAXWEAR', MAXWEAR],
  ])('착용인데 slot이 %s이면 invalidSlot에 1건 들어간다', (_label, slot) => {
    const broken = makeObjectInstance({ _id: 'w', equipped: true, slot })

    expect(diagnoseInventory([broken]).invalidSlot).toEqual([broken])
  })

  it('미착용이면 slot이 무효여도 invalidSlot에 들어가지 않는다', () => {
    const inventory = [
      makeObjectInstance({ equipped: false, slot: -1 }),
      makeObjectInstance({ equipped: false, slot: MAXWEAR }),
    ]

    expect(diagnoseInventory(inventory).invalidSlot).toEqual([])
  })

  it('입력 순서를 보존하고(동일 참조) 입력 배열을 변형하지 않는다', () => {
    const first = makeObjectInstance({ _id: 'w1', equipped: true, slot: null })
    const ok = makeObjectInstance({ _id: 'ok' })
    const second = makeObjectInstance({ _id: 'w2', equipped: true, slot: -1 })
    const inventory = Object.freeze([first, ok, second])

    const report = diagnoseInventory(inventory)

    expect(report.invalidSlot.map((i) => i._id)).toEqual(['w1', 'w2'])
    expect(report.invalidSlot[0]).toBe(first)
    expect(inventory).toEqual([first, ok, second])
  })
})
