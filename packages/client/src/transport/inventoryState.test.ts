// 본인 인벤 상태 전이 — insertAt(위치 삽입, clamp)·removeById(id 제거, 없으면 같은 참조)의 순수 함수 검증.
import { describe, it, expect } from 'vitest'
import { makeItemView } from '../test/inventoryFixtures.testutil.js'
import { insertAt, removeById, type InventoryState } from './inventoryState.js'

const A = makeItemView({ id: 'a', name: '단검' })
const B = makeItemView({ id: 'b', name: '투구', equipped: true, slot: 6 })
const C = makeItemView({ id: 'c', name: '물약' })
const D = makeItemView({ id: 'd', name: '물약' })
const NEW = makeItemView({ id: 'n', name: '반지' })

describe('insertAt', () => {
  it.each([
    ['front', 0, [NEW, A, B, C]],
    ['middle', 2, [A, B, NEW, C]],
    ['end', 3, [A, B, C, NEW]],
  ] as const)('inserts at the %s', (_label, index, expected) => {
    const before: InventoryState = [A, B, C]
    expect(insertAt(before, NEW, index)).toEqual(expected)
  })

  it('appends to the end when index exceeds length (clamp)', () => {
    expect(insertAt([A, B], NEW, 99)).toEqual([A, B, NEW])
  })

  it('inserts into an empty inventory', () => {
    expect(insertAt([], NEW, 0)).toEqual([NEW])
  })

  it('returns a new array and leaves the input untouched', () => {
    const before: InventoryState = [A, B]
    const after = insertAt(before, NEW, 1)
    expect(after).not.toBe(before)
    expect(before).toEqual([A, B])
    // 기존 원소 참조는 그대로 유지한다.
    expect(after[0]).toBe(A)
    expect(after[1]).toBe(NEW)
    expect(after[2]).toBe(B)
  })

  // 서버는 삽입한 뒤 배열 위치를 index로 보낸다 — S[i]를 뺀 배열에 i 위치로 끼우면 S로 돌아와야 한다.
  // client에는 fast-check가 없어 길이 0~4의 고정 서버 배열을 전수한다.
  it('restores every server array of length 0..4 for every removed position', () => {
    const pool = [A, B, C, D]
    let cases = 0
    for (let len = 0; len <= pool.length; len++) {
      const server = pool.slice(0, len)
      for (let i = 0; i < server.length; i++) {
        const item = server[i]
        if (item === undefined) throw new Error('unreachable')
        const without = [...server.slice(0, i), ...server.slice(i + 1)]
        expect(insertAt(without, item, i)).toEqual(server)
        cases++
      }
    }
    // 0+1+2+3+4 = 10 케이스가 실제로 돌았음을 고정한다.
    expect(cases).toBe(10)
  })
})

describe('removeById', () => {
  it('removes the matching item into a new array', () => {
    const before: InventoryState = [A, B, C]
    const after = removeById(before, 'b')
    expect(after).toEqual([A, C])
    expect(after).not.toBe(before)
    expect(before).toEqual([A, B, C])
  })

  it('returns the same reference when no item matches', () => {
    const before: InventoryState = [A, B]
    expect(removeById(before, 'missing')).toBe(before)
  })

  it('returns the same reference for an empty inventory', () => {
    const before: InventoryState = []
    expect(removeById(before, 'a')).toBe(before)
  })
})
