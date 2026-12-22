import fc from 'fast-check'
import { describe, it, expect } from 'vitest'
import { F_ISSET, OCURSE } from '../world/hexFlags.js'
import { ownedDocArb } from './itemArbitraries.testutil.js'
import { uncurseEquipped } from './uncurse.js'

/** uncurseEquipped 불변식 — 임의 소지품에서 착용품의 OCURSE(22) 말고는 아무것도 바뀌지 않는다. */

const OBJECT_FLAG_BITS = 64
const OTHER_BITS = Array.from({ length: OBJECT_FLAG_BITS }, (_, bit) => bit).filter(
  (bit) => bit !== OCURSE,
)

const inventoryArb = fc.array(ownedDocArb, { maxLength: 6 })

describe('uncurseEquipped — property', () => {
  it('OCURSE 밖의 비트와 다른 필드는 그대로다', () => {
    fc.assert(
      fc.property(inventoryArb, (inventory) => {
        const next = uncurseEquipped(inventory).inventory
        expect(next).toHaveLength(inventory.length)
        next.forEach((doc, i) => {
          const before = inventory[i]
          if (before === undefined) throw new Error('원본 문서 없음')
          expect({ ...doc, flags: before.flags }).toEqual(before)
          expect(OTHER_BITS.filter((bit) => F_ISSET(doc.flags, bit))).toEqual(
            OTHER_BITS.filter((bit) => F_ISSET(before.flags, bit)),
          )
        })
      }),
    )
  })

  it('착용품에는 저주가 남지 않고, 바뀐 목록은 착용한 저주품과 정확히 같다', () => {
    fc.assert(
      fc.property(inventoryArb, (inventory) => {
        const { inventory: next, changed } = uncurseEquipped(inventory)
        expect(next.some((doc) => doc.equipped && F_ISSET(doc.flags, OCURSE))).toBe(false)
        const expected = next.filter((_doc, i) => {
          const before = inventory[i]
          return before !== undefined && before.equipped && F_ISSET(before.flags, OCURSE)
        })
        expect(changed).toEqual(expected)
        // 바뀌지 않은 문서는 같은 참조로 남는다.
        next.forEach((doc, i) => {
          if (!changed.includes(doc)) expect(doc).toBe(inventory[i])
        })
      }),
    )
  })
})
