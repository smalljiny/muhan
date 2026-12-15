import { describe, it, expect } from 'vitest'
import { ITEM_DELIVERIES } from './castContext.js'
import { allItems, itemNoticeCell, type ItemNoticeTable } from './itemNotice.js'

/**
 * itemNotice — 계열 공용 아이템 경로 통지 표(지원 T4.4·버프 T5.3·디버프 Story 6). CAST는 칸이 없어 언제나
 * `cast`이고, 아이템 경로는 자기/타인 칸에서 경로 칸을 읽는다.
 */

type Key = 'cast' | 'a' | 'b'

const TABLE: ItemNoticeTable<Key> = {
  self: { scroll: 'a', potion: 'b', wand: 'cast' },
  other: { scroll: 'b', potion: 'cast', wand: 'a' },
}

describe('allItems', () => {
  it('아이템 경로 3종 칸을 같은 값으로 채운다', () => {
    expect(allItems('x')).toEqual({ scroll: 'x', potion: 'x', wand: 'x' })
  })
})

describe('itemNoticeCell', () => {
  it.each([true, false])('CAST는 표와 무관하게 cast다 — 자기 %s', (isSelf) => {
    expect(itemNoticeCell(TABLE, 'cast', isSelf)).toBe('cast')
  })

  it.each(ITEM_DELIVERIES)('%s 자기 대상은 self 칸을 읽는다', (delivery) => {
    expect(itemNoticeCell(TABLE, delivery, true)).toBe(TABLE.self[delivery])
  })

  it.each(ITEM_DELIVERIES)('%s 타인 대상은 other 칸을 읽는다', (delivery) => {
    expect(itemNoticeCell(TABLE, delivery, false)).toBe(TABLE.other[delivery])
  })
})
