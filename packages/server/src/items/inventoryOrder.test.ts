import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { compareEucKr, compareIdBytes, type ObjectInstance } from 'shared'
import {
  compareInventoryOrder,
  insertAllByInventoryOrder,
  insertByInventoryOrder,
} from './inventoryOrder.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'

/**
 * 인벤 순서 계약(스펙 목표 3, D4) — 라이브 인벤은 (이름 EUC-KR 바이트, adjustment, `_id` UTF-8 바이트)
 * 전순서 `compareInventoryOrder`로 유지한다. 진입 정렬(`overlayPendingObjects`)과 라이브 삽입이 같은
 * 전순서를 써야 재접속 전후 서수가 같다.
 */

type Key = { _id: string; name: string; adjustment?: number }

const doc = ({ _id, name, adjustment = 0 }: Key): ObjectInstance =>
  makeObjectInstance({ _id, name, adjustment })
const ids = (inventory: readonly ObjectInstance[]): string[] => inventory.map((o) => o._id)

// 한글 이름 — Unicode 코드포인트 순과 EUC-KR 바이트 순이 같은 KS 완성형만 쓴다.
const SWORD = doc({ _id: 'z-1', name: '검' })
const BOOK = doc({ _id: 'y-1', name: '책' })
const BAG = doc({ _id: 'x-1', name: '가방' })

describe('compareInventoryOrder', () => {
  it('이름이 다르면 EUC-KR 이름 순서다(_id·adjustment와 무관)', () => {
    const a = doc({ _id: 'z', name: '가방', adjustment: 9 })
    const b = doc({ _id: 'a', name: '검', adjustment: 0 })
    expect(compareInventoryOrder(a, b)).toBeLessThan(0)
    expect(compareInventoryOrder(b, a)).toBeGreaterThan(0)
  })

  it('이름이 같으면 adjustment 오름차순이다(_id와 무관)', () => {
    const low = doc({ _id: 'z', name: '검', adjustment: 1 })
    const high = doc({ _id: 'a', name: '검', adjustment: 3 })
    expect(compareInventoryOrder(low, high)).toBeLessThan(0)
    expect(compareInventoryOrder(high, low)).toBeGreaterThan(0)
  })

  it('(이름, adjustment)가 같으면 _id UTF-8 바이트 순이다', () => {
    // '\u{10000}'(F0..)은 UTF-16 코드 단위로는 '｡'(EF BD A1)보다 앞이지만 바이트로는 뒤다.
    const supplementary = doc({ _id: '\u{10000}', name: '검' })
    const halfwidth = doc({ _id: '｡', name: '검' })
    expect(compareInventoryOrder(halfwidth, supplementary)).toBeLessThan(0)
    expect(compareInventoryOrder(supplementary, halfwidth)).toBeGreaterThan(0)
  })

  it('세 키가 모두 같을 때만 0이다', () => {
    expect(
      compareInventoryOrder(doc({ _id: 'a', name: '검' }), doc({ _id: 'a', name: '검' })),
    ).toBe(0)
  })
})

describe('insertByInventoryOrder', () => {
  it('빈 인벤에 넣으면 원소 하나짜리 새 배열이고 위치는 0이다', () => {
    const inventory: readonly ObjectInstance[] = []
    const result = insertByInventoryOrder(inventory, SWORD)
    expect(result.inventory).toEqual([SWORD])
    expect(result.inventory).not.toBe(inventory)
    expect(result.index).toBe(0)
  })

  it('_id 순서가 아니라 이름 순서 위치에 넣고 그 위치를 돌려준다', () => {
    // _id 순서로는 BAG(x) < BOOK(y) < SWORD(z)지만 이름 순서는 가방 < 검 < 책이다.
    const result = insertByInventoryOrder([BAG, BOOK], SWORD)
    expect(ids(result.inventory)).toEqual(['x-1', 'z-1', 'y-1'])
    expect(result.index).toBe(1)
    expect(result.inventory[result.index]).toBe(SWORD)
  })

  it('맨 앞 삽입은 위치 0, 맨 끝 삽입은 기존 길이다', () => {
    const atFront = insertByInventoryOrder([SWORD, BOOK], BAG)
    expect(atFront.index).toBe(0)
    expect(atFront.inventory[0]).toBe(BAG)

    const atEnd = insertByInventoryOrder([BAG, SWORD], BOOK)
    expect(atEnd.index).toBe(2)
    expect(atEnd.inventory[2]).toBe(BOOK)
  })

  it('동명 아이템은 adjustment 오름차순 자리에 들어간다', () => {
    const plus1 = doc({ _id: 'c', name: '검', adjustment: 1 })
    const plus3 = doc({ _id: 'a', name: '검', adjustment: 3 })
    const plus2 = doc({ _id: 'b', name: '검', adjustment: 2 })
    const result = insertByInventoryOrder([plus1, plus3], plus2)
    expect(result.inventory).toEqual([plus1, plus2, plus3])
    expect(result.index).toBe(1)
  })

  it('(이름, adjustment)가 같으면 _id 바이트 순 자리에 들어간다', () => {
    const a = doc({ _id: 'a', name: '검' })
    const c = doc({ _id: 'c', name: '검' })
    const b = doc({ _id: 'b', name: '검' })
    const result = insertByInventoryOrder([a, c], b)
    expect(ids(result.inventory)).toEqual(['a', 'b', 'c'])
    expect(result.index).toBe(1)
  })

  it('세 키가 모두 같은 문서가 있으면 그 뒤에 넣는다(안정 삽입)', () => {
    const existing = doc({ _id: 'a', name: '검' })
    const added = doc({ _id: 'a', name: '검' })
    const result = insertByInventoryOrder([existing], added)
    expect(result.index).toBe(1)
    expect(result.inventory[0]).toBe(existing)
    expect(result.inventory[1]).toBe(added)
  })

  it('입력 배열과 원소를 변형하지 않고, 기존 원소 참조는 유지한다', () => {
    const inventory = [BAG, BOOK]
    const snapshot = structuredClone(inventory)
    const result = insertByInventoryOrder(inventory, SWORD)
    expect(inventory).toEqual(snapshot)
    expect(inventory).toHaveLength(2)
    expect(result.inventory[0]).toBe(BAG)
    expect(result.inventory[2]).toBe(BOOK)
  })

  it('name·adjustment·_id만 있는 최소 구조도 받는다', () => {
    const result = insertByInventoryOrder([{ _id: 'b', name: '책', adjustment: 0 }], {
      _id: 'a',
      name: '검',
      adjustment: 0,
    })
    expect(result.index).toBe(0)
  })
})

describe('insertAllByInventoryOrder', () => {
  it('문서를 차례로 정렬 삽입하고 항목별로 그 시점 위치를 돌려준다', () => {
    const result = insertAllByInventoryOrder([SWORD], [BOOK, BAG])
    expect(result.inventory).toEqual([BAG, SWORD, BOOK])
    // BOOK은 넣을 당시 [검] 뒤(1), BAG은 [검, 책] 앞(0)이다.
    expect(result.inserted).toEqual([
      { doc: BOOK, index: 1 },
      { doc: BAG, index: 0 },
    ])
  })

  it('빈 문서 목록이면 같은 내용의 인벤과 빈 inserted를 돌려준다', () => {
    const result = insertAllByInventoryOrder([SWORD], [])
    expect(result.inventory).toEqual([SWORD])
    expect(result.inserted).toEqual([])
  })

  it('입력 배열을 변형하지 않는다', () => {
    const inventory = [SWORD]
    const snapshot = structuredClone(inventory)
    insertAllByInventoryOrder(inventory, [BOOK, BAG])
    expect(inventory).toEqual(snapshot)
  })
})

// 이름 후보 — 한글·전각·한자·ASCII 혼재(EUC-KR 바이트 순이 코드포인트 순과 다른 문자 포함).
const NAMES = ['검', '책', '가방', '갑옷', '劍', 'Ａ', 'sword', '각', '검집']
const ID_CHARS = ['a', 'b', 'seed', '가', '｡', '\u{10000}', '0', 'f']

const keyArb = fc.record({
  _id: fc
    .array(fc.constantFrom(...ID_CHARS), { minLength: 1, maxLength: 3 })
    .map((cs) => cs.join('')),
  name: fc.constantFrom(...NAMES),
  adjustment: fc.integer({ min: -3, max: 3 }),
})

describe('inventory order property', () => {
  it('빈 인벤에서 차례로 삽입한 결과는 compareInventoryOrder 전체 정렬과 같다', () => {
    fc.assert(
      fc.property(fc.array(keyArb, { maxLength: 12 }), (keys) => {
        const docs = keys.map(doc)
        const { inventory } = insertAllByInventoryOrder([], docs)
        const sorted = [...docs].sort(compareInventoryOrder)
        expect(inventory.map((o) => [o.name, o.adjustment, o._id])).toEqual(
          sorted.map((o) => [o.name, o.adjustment, o._id]),
        )
      }),
    )
  })

  it('정렬된 인벤에 한 건 삽입한 index는 새 배열에서 그 문서의 위치다', () => {
    fc.assert(
      fc.property(fc.array(keyArb, { maxLength: 10 }), keyArb, (keys, key) => {
        const inventory = keys.map(doc).sort(compareInventoryOrder)
        const added = doc(key)
        const result = insertByInventoryOrder(inventory, added)
        expect(result.inventory[result.index]).toBe(added)
        expect(result.inventory).toHaveLength(inventory.length + 1)
        for (let i = 1; i < result.inventory.length; i++) {
          expect(
            compareInventoryOrder(result.inventory[i - 1]!, result.inventory[i]!),
          ).toBeLessThanOrEqual(0)
        }
      }),
    )
  })

  it('전순서 키는 이름 → adjustment → _id 사전식이다', () => {
    fc.assert(
      fc.property(keyArb, keyArb, (ka, kb) => {
        const expected =
          compareEucKr(ka.name, kb.name) ||
          ka.adjustment - kb.adjustment ||
          compareIdBytes(ka._id, kb._id)
        expect(Math.sign(compareInventoryOrder(doc(ka), doc(kb)))).toBe(Math.sign(expected))
      }),
    )
  })
})
