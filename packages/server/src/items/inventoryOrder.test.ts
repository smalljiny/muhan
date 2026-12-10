import { describe, it, expect } from 'vitest'
import { compareIdBytes, type ObjectInstance } from 'shared'
import { insertAllById, insertById } from './inventoryOrder.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'

/**
 * insertById — 라이브 인벤을 `_id` UTF-8 바이트 사전순(compareIdBytes)으로 유지하는 정렬 삽입
 * (스펙 §3.4 인벤 순서 계약). 저장소 조회(Mongo simple 콜레이션)와 같은 순서여야 재접속 전후
 * 순서·서수가 같다.
 */

const doc = (id: string): ObjectInstance => makeObjectInstance({ _id: id })
const ids = (inventory: readonly ObjectInstance[]): string[] => inventory.map((o) => o._id)

// 혼재 id — 기존 시드 id, ObjectId hex, 비ASCII(한글), 보충 평면(이모지 U+1F600).
const SEED = 'seed-book'
const OBJECT_ID = '65a1b2c3d4e5f60718293a4b'
const KOREAN = '가방'
const SUPPLEMENTARY = '\u{1F600}'
// BMP 사설 영역 U+FFFD 근처 — UTF-16 코드 단위 비교로는 보충 평면(서로게이트 0xD83D)보다 뒤지만
// UTF-8 바이트(EF BF BD)로는 보충 평면(F0 …)보다 앞선다.
const HIGH_BMP = '�'

describe('insertById', () => {
  it('빈 인벤에 넣으면 원소 하나짜리 새 배열이고 위치는 0이다', () => {
    const inventory: readonly ObjectInstance[] = []
    const added = doc(OBJECT_ID)
    const result = insertById(inventory, added)
    expect(ids(result.inventory)).toEqual([OBJECT_ID])
    expect(result.inventory).not.toBe(inventory)
    expect(result.index).toBe(0)
    expect(result.inventory[result.index]).toBe(added)
  })

  it('혼재 id에서 compareIdBytes 순 위치에 삽입하고 그 위치를 돌려준다', () => {
    const sorted = [OBJECT_ID, SEED, KOREAN, HIGH_BMP, SUPPLEMENTARY]
    // 전제 — 고정한 기대 순서가 실제 compareIdBytes 순이다(JS 기본 정렬과는 다르다).
    expect([...sorted].sort(compareIdBytes)).toEqual(sorted)
    expect([...sorted].sort()).not.toEqual(sorted)

    for (const [index, id] of sorted.entries()) {
      const others = sorted.filter((other) => other !== id).map(doc)
      const added = doc(id)
      const result = insertById(others, added)
      expect(ids(result.inventory)).toEqual(sorted)
      expect(result.index).toBe(index)
      expect(result.inventory[result.index]).toBe(added)
    }
  })

  it('맨 앞 삽입은 위치 0, 맨 끝 삽입은 기존 길이다', () => {
    const inventory = [doc(SEED), doc(KOREAN)]

    const first = doc(OBJECT_ID)
    const atFront = insertById(inventory, first)
    expect(ids(atFront.inventory)).toEqual([OBJECT_ID, SEED, KOREAN])
    expect(atFront.index).toBe(0)
    expect(atFront.inventory[atFront.index]).toBe(first)

    const last = doc(SUPPLEMENTARY)
    const atEnd = insertById(inventory, last)
    expect(ids(atEnd.inventory)).toEqual([SEED, KOREAN, SUPPLEMENTARY])
    expect(atEnd.index).toBe(inventory.length)
    expect(atEnd.inventory[atEnd.index]).toBe(last)
  })

  it('같은 _id가 이미 있으면 그 뒤에 넣고 그 위치를 돌려준다(안정 삽입)', () => {
    const existing = doc(SEED)
    const inventory = [doc(OBJECT_ID), existing, doc(KOREAN)]
    const added = doc(SEED)
    const result = insertById(inventory, added)
    expect(ids(result.inventory)).toEqual([OBJECT_ID, SEED, SEED, KOREAN])
    expect(result.index).toBe(2)
    expect(result.inventory[1]).toBe(existing)
    expect(result.inventory[result.index]).toBe(added)
  })

  it('입력 배열과 원소를 변형하지 않고, 기존 원소 참조는 유지한다', () => {
    const first = doc(SEED)
    const second = doc(SUPPLEMENTARY)
    const inventory = [first, second]
    const snapshot = structuredClone(inventory)
    const added = doc(KOREAN)
    const result = insertById(inventory, added)
    expect(inventory).toEqual(snapshot)
    expect(inventory).toHaveLength(2)
    expect(result.inventory[0]).toBe(first)
    expect(result.inventory[1]).toBe(added)
    expect(result.inventory[2]).toBe(second)
    expect(result.index).toBe(1)
    expect(result.inventory[result.index]).toBe(added)
  })
})

describe('insertAllById', () => {
  it('문서를 차례로 정렬 삽입하고 항목별로 그 시점 위치를 돌려준다', () => {
    const first = doc(KOREAN)
    const second = doc(OBJECT_ID)
    const inventory = [doc(SEED)]
    const result = insertAllById(inventory, [first, second])
    expect(ids(result.inventory)).toEqual([OBJECT_ID, SEED, KOREAN])
    // KOREAN은 넣을 당시 [SEED] 뒤(1), OBJECT_ID는 [SEED, KOREAN] 앞(0)이다.
    expect(result.inserted).toEqual([
      { doc: first, index: 1 },
      { doc: second, index: 0 },
    ])
  })

  it('빈 문서 목록이면 같은 내용의 인벤과 빈 inserted를 돌려준다', () => {
    const inventory = [doc(SEED)]
    const result = insertAllById(inventory, [])
    expect(ids(result.inventory)).toEqual([SEED])
    expect(result.inserted).toEqual([])
  })

  it('입력 배열을 변형하지 않는다', () => {
    const inventory = [doc(SEED)]
    const snapshot = structuredClone(inventory)
    insertAllById(inventory, [doc(KOREAN), doc(OBJECT_ID)])
    expect(inventory).toEqual(snapshot)
  })
})
