import { describe, it, expect } from 'vitest'
import { compareIdBytes, type ObjectInstance } from 'shared'
import { insertById } from './inventoryOrder.js'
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
  it('빈 인벤에 넣으면 원소 하나짜리 새 배열이다', () => {
    const inventory: readonly ObjectInstance[] = []
    const result = insertById(inventory, doc(OBJECT_ID))
    expect(ids(result)).toEqual([OBJECT_ID])
    expect(result).not.toBe(inventory)
  })

  it('혼재 id에서 compareIdBytes 순 위치에 삽입한다', () => {
    const sorted = [OBJECT_ID, SEED, KOREAN, HIGH_BMP, SUPPLEMENTARY]
    // 전제 — 고정한 기대 순서가 실제 compareIdBytes 순이다(JS 기본 정렬과는 다르다).
    expect([...sorted].sort(compareIdBytes)).toEqual(sorted)
    expect([...sorted].sort()).not.toEqual(sorted)

    for (const [index, id] of sorted.entries()) {
      const others = sorted.filter((other) => other !== id).map(doc)
      const result = insertById(others, doc(id))
      expect(ids(result)).toEqual(sorted)
      expect(result[index]?._id).toBe(id)
    }
  })

  it('맨 앞·맨 끝 삽입', () => {
    const inventory = [doc(SEED), doc(KOREAN)]
    expect(ids(insertById(inventory, doc(OBJECT_ID)))).toEqual([OBJECT_ID, SEED, KOREAN])
    expect(ids(insertById(inventory, doc(SUPPLEMENTARY)))).toEqual([SEED, KOREAN, SUPPLEMENTARY])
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
    expect(result[0]).toBe(first)
    expect(result[1]).toBe(added)
    expect(result[2]).toBe(second)
  })
})
