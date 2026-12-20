import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  compareObjectOrder,
  insertCreature,
  insertFloorItem,
  insertionIndex,
  orderOccupants,
  withContained,
} from './nameOrder.js'

/**
 * nameOrder 검증(스펙 §3.2).
 * 참조는 오라클 `add_crt_rom`·`add_obj_rom`·`add_obj_obj` 루프를 이 파일 안에 독립 구현한다:
 * 이름을 EUC-KR 바이트로 직접 만들고(`TextDecoder('euc-kr')`로 디코드해 이름을 얻는다),
 * "`Buffer.compare(기존, 새것) > 0`(동률이면 adjustment 비교)인 첫 원소 앞, 없으면 끝"에 넣는다.
 * 참조는 compareEucKr를 쓰지 않는다.
 */

const decoder = new TextDecoder('euc-kr', { fatal: true })

/** 디코더가 받는 KS 2바이트 칸 목록. */
const KS_CELLS: readonly (readonly [number, number])[] = (() => {
  const cells: [number, number][] = []
  for (let lead = 0xa1; lead <= 0xfe; lead++) {
    for (let trail = 0xa1; trail <= 0xfe; trail++) {
      try {
        decoder.decode(new Uint8Array([lead, trail]))
        cells.push([lead, trail])
      } catch {
        // 디코드 실패 칸은 생성하지 않는다
      }
    }
  }
  return cells
})()

const unitArb: fc.Arbitrary<readonly number[]> = fc.oneof(
  fc.integer({ min: 0x20, max: 0x7e }).map((b) => [b]),
  fc.constantFrom(...KS_CELLS).map(([lead, trail]) => [lead, trail]),
)

/** 동률이 자주 나오도록 작은 이름 풀을 섞는다. */
const NAME_POOL: readonly number[][] = [
  [0xb0, 0xed, 0xba, 0xed, 0xb8, 0xb0], // 고블린
  [0xb0, 0xed, 0xba, 0xed, 0xb8, 0xb0, 0x20, 0xb4, 0xeb, 0xc0, 0xe5], // 고블린 대장
  [0xb0, 0xa1], // 가
  [0xb3, 0xaa], // 나
  [0x41],
]

const bytesArb: fc.Arbitrary<Buffer> = fc
  .oneof(
    fc.constantFrom(...NAME_POOL),
    fc.array(unitArb, { minLength: 1, maxLength: 4 }).map((units) => units.flat()),
  )
  .map((bytes) => Buffer.from(bytes))

type Ref = { readonly bytes: Buffer; readonly adjustment: number; readonly tag: number }

const refArb: fc.Arbitrary<Omit<Ref, 'tag'>> = fc.record({
  bytes: bytesArb,
  adjustment: fc.integer({ min: 0, max: 3 }),
})

/** 오라클 루프 참조: 첫 번째로 더 큰 원소 앞, 없으면 끝. */
function referenceInsert(list: readonly Ref[], item: Ref, useAdjustment: boolean): Ref[] {
  const out = [...list]
  let i = 0
  for (; i < out.length; i++) {
    const existing = out[i] as Ref
    const byBytes = Buffer.compare(existing.bytes, item.bytes)
    const order = byBytes !== 0 || !useAdjustment ? byBytes : existing.adjustment - item.adjustment
    if (order > 0) break
  }
  out.splice(i, 0, item)
  return out
}

/** 참조 원소 → 구현 입력(name은 디코드, tag로 동일성 추적). */
const toItem = (r: Ref) => ({
  name: decoder.decode(r.bytes),
  adjustment: r.adjustment,
  tag: r.tag,
})

const tagged = (rs: readonly Omit<Ref, 'tag'>[], offset: number): Ref[] =>
  rs.map((r, i) => ({ ...r, tag: offset + i }))

const scenarioArb = fc.record({
  initial: fc.array(refArb, { maxLength: 6 }),
  inserts: fc.array(refArb, { minLength: 1, maxLength: 6 }),
})

const tagsOf = (xs: readonly { tag: number }[]): number[] => xs.map((x) => x.tag)

describe('참조 오라클 루프 대조(property)', () => {
  it('insertCreature는 이름만 비교한 참조 결과와 같다(미정렬 초기 목록 포함)', () => {
    fc.assert(
      fc.property(scenarioArb, ({ initial, inserts }) => {
        let ref = tagged(initial, 0)
        const room = { creatures: ref.map(toItem) }
        for (const ins of tagged(inserts, 100)) {
          ref = referenceInsert(ref, ins, false)
          insertCreature(room, toItem(ins))
        }
        expect(tagsOf(room.creatures)).toEqual(tagsOf(ref))
      }),
      { numRuns: 500 },
    )
  })

  it('insertFloorItem은 (이름, adjustment) 참조 결과와 같다', () => {
    fc.assert(
      fc.property(scenarioArb, ({ initial, inserts }) => {
        let ref = tagged(initial, 0)
        const items = ref.map(toItem)
        for (const ins of tagged(inserts, 100)) {
          ref = referenceInsert(ref, ins, true)
          insertFloorItem(items, toItem(ins))
        }
        expect(tagsOf(items)).toEqual(tagsOf(ref))
      }),
      { numRuns: 500 },
    )
  })

  it('withContained는 (이름, adjustment) 참조 결과와 같고 index가 새 원소 위치다', () => {
    fc.assert(
      fc.property(scenarioArb, ({ initial, inserts }) => {
        let ref = tagged(initial, 0)
        let contains: readonly ReturnType<typeof toItem>[] = ref.map(toItem)
        for (const ins of tagged(inserts, 100)) {
          ref = referenceInsert(ref, ins, true)
          const result = withContained(contains, toItem(ins))
          expect(result.contains[result.index]?.tag).toBe(ins.tag)
          contains = result.contains
        }
        expect(tagsOf(contains)).toEqual(tagsOf(ref))
      }),
      { numRuns: 500 },
    )
  })
})

const named = (name: string, adjustment = 0, tag = 0) => ({ name, adjustment, tag })

describe('고정 케이스', () => {
  it('동률은 기존 원소 뒤에 붙는다', () => {
    const room = { creatures: [named('고블린', 0, 1), named('오크', 0, 2)] }
    insertCreature(room, named('고블린', 0, 3))
    expect(tagsOf(room.creatures)).toEqual([1, 3, 2])
  })

  it('몬스터는 adjustment를 보지 않는다', () => {
    const room = { creatures: [named('고블린', 5, 1)] }
    insertCreature(room, named('고블린', 0, 2))
    expect(tagsOf(room.creatures)).toEqual([1, 2])
  })

  it('아이템은 같은 이름이면 작은 adjustment가 앞이다', () => {
    const items = [named('검', 1, 1), named('검', 3, 2)]
    insertFloorItem(items, named('검', 2, 3))
    insertFloorItem(items, named('검', 0, 4))
    insertFloorItem(items, named('검', 3, 5))
    expect(tagsOf(items)).toEqual([4, 1, 3, 2, 5])
  })

  it('미정렬 [나, 가]에 다를 넣으면 [나, 가, 다]다(전체 정렬과 다름)', () => {
    const room = { creatures: [named('나'), named('가')] }
    insertCreature(room, named('다'))
    expect(room.creatures.map((c) => c.name)).toEqual(['나', '가', '다'])
  })

  it('미정렬 [나, 가]에 가를 넣으면 첫 원소 나가 더 크므로 [가, 나, 가]다', () => {
    const items = [named('나'), named('가')]
    insertFloorItem(items, named('가'))
    expect(items.map((c) => c.name)).toEqual(['가', '나', '가'])
  })

  it('고블린 대장 뒤에 고블린이 오면 고블린이 앞에 선다', () => {
    const room = { creatures: [named('고블린 대장')] }
    insertCreature(room, named('고블린'))
    expect(room.creatures.map((c) => c.name)).toEqual(['고블린', '고블린 대장'])
  })

  it('withContained는 입력 배열을 바꾸지 않는다', () => {
    const contains = Object.freeze([named('나', 0, 1), named('라', 0, 2)])
    const result = withContained(contains, named('다', 0, 3))
    expect(tagsOf(contains)).toEqual([1, 2])
    expect(result.contains).not.toBe(contains)
    expect(tagsOf(result.contains)).toEqual([1, 3, 2])
    expect(result.index).toBe(1)
  })

  it('withContained는 빈 목록에서 index 0을 돌려준다', () => {
    expect(withContained([], named('가'))).toEqual({ contains: [named('가')], index: 0 })
  })

  it('insertionIndex는 cmp > 0인 첫 i, 없으면 length다', () => {
    const cmp = (a: number, b: number) => a - b
    expect(insertionIndex([3, 1, 5], 2, cmp)).toBe(0)
    expect(insertionIndex([1, 2, 2], 2, cmp)).toBe(3)
    expect(insertionIndex([], 2, cmp)).toBe(0)
  })

  it('compareObjectOrder는 이름 먼저, 같으면 adjustment 차다', () => {
    expect(compareObjectOrder(named('가', 9), named('나', 0))).toBeLessThan(0)
    expect(compareObjectOrder(named('가', 2), named('가', 5))).toBe(-3)
    expect(compareObjectOrder(named('가', 1), named('가', 1))).toBe(0)
  })
})

describe('orderOccupants', () => {
  const names: Record<string, string | undefined> = {
    c1: '테이',
    c2: '테스토스',
    c3: undefined,
    c4: '',
    c5: '가람',
  }
  const nameOf = (id: string): string | undefined => names[id]

  it('도착 순서와 무관하게 이름 순서로 돌려준다', () => {
    const expected = [
      { characterId: 'c5', name: '가람' },
      { characterId: 'c2', name: '테스토스' },
      { characterId: 'c1', name: '테이' },
    ]
    expect(orderOccupants(new Set(['c1', 'c2', 'c5']), nameOf)).toEqual(expected)
    expect(orderOccupants(new Set(['c5', 'c1', 'c2']), nameOf)).toEqual(expected)
  })

  it('이름이 undefined·빈 문자열인 id는 뺀다', () => {
    expect(orderOccupants(['c3', 'c4', 'c1'], nameOf)).toEqual([
      { characterId: 'c1', name: '테이' },
    ])
  })

  it('입력 Set을 바꾸지 않는다', () => {
    const ids = new Set(['c1', 'c3', 'c2'])
    orderOccupants(ids, nameOf)
    expect([...ids]).toEqual(['c1', 'c3', 'c2'])
  })
})
