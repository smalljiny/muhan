import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil'
import { orderEquipped, WEAR_SLOT_ORDER } from './wearSlots'

// 오라클 `equip_list`(legacy/muhan/src/command3.c:637-682)의 출력 순서·라벨을 그대로 옮긴 20행 표.
// slot은 0-based(`wearflag − 1`, legacy/muhan/src/mtype.h:209-230). 구현 표와 독립된 리터럴로 고정한다.
const ORACLE_TABLE: readonly (readonly [order: number, label: string, slot: number])[] = [
  [1, '머리', 6], // HEAD 7
  [2, '얼굴', 18], // FACE 19
  [3, '목', 3], // NECK1 4
  [4, '목', 4], // NECK2 5
  [5, '몸', 0], // BODY 1
  [6, '팔', 1], // ARMS 2
  [7, '손', 5], // HANDS 6
  [8, '손가락', 8], // FINGER1 9
  [9, '손가락', 9],
  [10, '손가락', 10],
  [11, '손가락', 11],
  [12, '손가락', 12],
  [13, '손가락', 13],
  [14, '손가락', 14],
  [15, '손가락', 15], // FINGER8 16
  [16, '다리', 2], // LEGS 3
  [17, '발', 7], // FEET 8
  [18, '쥔물건', 16], // HELD 17
  [19, '방패', 17], // SHIELD 18
  [20, '무기', 19], // WIELD 20
]

function equippedAt(slot: number, name = `slot-${slot}`) {
  return makeItemView({ id: `id-${slot}`, name, equipped: true, slot })
}

describe('WEAR_SLOT_ORDER', () => {
  it('오라클 equip_list의 라벨·순서 20행 표와 같다', () => {
    expect(WEAR_SLOT_ORDER).toEqual(ORACLE_TABLE.map(([, label, slot]) => ({ slot, label })))
  })

  it('slot 0~19가 정확히 한 번씩 나온다', () => {
    const slots = WEAR_SLOT_ORDER.map((entry) => entry.slot)
    expect(slots).toHaveLength(20)
    expect([...slots].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i))
  })
})

describe('orderEquipped', () => {
  it('뒤섞인 인벤 순서의 20슬롯 착용품을 오라클 순서로 돌려준다', () => {
    const shuffled = [19, 0, 7, 12, 3, 16, 6, 9, 2, 18, 14, 5, 11, 1, 17, 4, 8, 15, 10, 13].map(
      (slot) => equippedAt(slot),
    )

    const result = orderEquipped(shuffled)

    expect(result.map(({ label, item }) => [label, item.slot])).toEqual(
      ORACLE_TABLE.map(([, label, slot]) => [label, slot]),
    )
  })

  it('같은 slot이 둘 이상이면 인벤 순서대로 모두 돌려준다', () => {
    const first = makeItemView({ id: 'a', name: '투구', equipped: true, slot: 6 })
    const body = makeItemView({ id: 'b', name: '갑옷', equipped: true, slot: 0 })
    const second = makeItemView({ id: 'c', name: '두건', equipped: true, slot: 6 })

    const result = orderEquipped([first, body, second])

    expect(result.map(({ label, item }) => [label, item.id])).toEqual([
      ['머리', 'a'],
      ['머리', 'c'],
      ['몸', 'b'],
    ])
    expect(result[0]?.item).toBe(first)
  })

  it.each([
    ['null', null],
    ['-1', -1],
    ['20', 20],
  ])('equipped인데 slot이 %s이면 제외한다', (_, slot) => {
    const broken = makeItemView({ id: 'x', equipped: true, slot })
    const ok = equippedAt(19, '장검')

    expect(orderEquipped([broken, ok]).map(({ item }) => item.id)).toEqual(['id-19'])
  })

  it('equipped: false는 slot과 무관하게 제외한다', () => {
    const carried = makeItemView({ id: 'carried', equipped: false, slot: 6 })

    expect(orderEquipped([carried])).toEqual([])
  })

  it('빈 인벤이면 빈 배열을 돌려준다', () => {
    expect(orderEquipped([])).toEqual([])
  })
})
