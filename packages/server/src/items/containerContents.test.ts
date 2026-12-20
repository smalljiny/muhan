import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { OCONTN } from '../world/hexFlags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { toContainedObject } from './containedConversion.js'
import { addToOwnedContainer, removeFromOwnedContainer, replaceById } from './containerContents.js'

/** 소유 컨테이너 내용물 갱신 — 새 문서를 만들고 `shotscur`를 ±1 한다(입력 불변). */

function bag(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-bag',
    name: '자루',
    flags: flagsHex(OCONTN),
    shotsmax: 5,
    ...overrides,
  })
}

const apple = toContainedObject(makeObjectInstance({ _id: 'obj-apple', name: '사과' }))
const pear = toContainedObject(makeObjectInstance({ _id: 'obj-pear', name: '배' }))

describe('addToOwnedContainer', () => {
  it('내용물을 이름 순서 자리에 넣고 shotscur를 1 늘린 새 문서를 돌려준다', () => {
    const container = bag({ contains: [apple], shotscur: 1 })
    const next = addToOwnedContainer(container, pear)

    // '배' < '사과'(EUC-KR 바이트)라 사과 앞에 들어간다.
    expect(next).toEqual({ ...container, contains: [pear, apple], shotscur: 2 })
    expect(next).not.toBe(container)
    expect(next.contains).not.toBe(container.contains)
    expect(container.contains).toEqual([apple])
    expect(container.shotscur).toBe(1)
  })
})

describe('removeFromOwnedContainer', () => {
  it('그 위치의 내용물을 빼고 shotscur를 1 줄인 새 문서를 돌려준다', () => {
    const container = bag({ contains: [apple, pear], shotscur: 2 })
    const next = removeFromOwnedContainer(container, 0)

    expect(next).toEqual({ ...container, contains: [pear], shotscur: 1 })
    expect(container.contains).toEqual([apple, pear])
  })

  it('shotscur는 0 아래로 내려가지 않는다', () => {
    const container = bag({ contains: [apple], shotscur: 0 })
    expect(removeFromOwnedContainer(container, 0).shotscur).toBe(0)
  })
})

describe('replaceById', () => {
  it('같은 _id 항목을 새 문서로 바꾼 새 배열(순서 유지)', () => {
    const a = makeObjectInstance({ _id: 'a' })
    const b = bag({ _id: 'b' })
    const c = makeObjectInstance({ _id: 'c' })
    const inventory = [a, b, c]
    const nextB = addToOwnedContainer(b, apple)

    const next = replaceById(inventory, nextB)

    expect(next).toEqual([a, nextB, c])
    expect(next).not.toBe(inventory)
    expect(inventory[1]).toBe(b)
  })

  it('없는 _id면 같은 내용의 새 배열', () => {
    const a = makeObjectInstance({ _id: 'a' })
    expect(replaceById([a], bag({ _id: 'zz' }))).toEqual([a])
  })
})

describe('addToOwnedContainer — 이름 순서 삽입(D9)', () => {
  it('(이름, adjustment) 순으로 더 큰 첫 내용물 앞에 넣는다(정렬 가정 없음)', () => {
    const helm = toContainedObject(makeObjectInstance({ name: '투구' }))
    const mask = toContainedObject(makeObjectInstance({ name: '가면' }))
    const container = bag({ contains: [helm, mask], shotscur: 2 })

    expect(addToOwnedContainer(container, apple).contains).toEqual([apple, helm, mask])
    expect(container.contains).toEqual([helm, mask])
  })

  it('같은 이름이면 adjustment가 같은 원소 뒤, 더 큰 원소 앞에 넣는다', () => {
    const named = (adjustment: number) =>
      toContainedObject(makeObjectInstance({ name: '사과', adjustment }))
    const [low, mid, high] = [named(1), named(1), named(2)]
    const container = bag({ contains: [low, high], shotscur: 2 })

    const next = addToOwnedContainer(container, mid)
    expect(next.contains[0]).toBe(low)
    expect(next.contains[1]).toBe(mid)
    expect(next.contains[2]).toBe(high)
  })
})
