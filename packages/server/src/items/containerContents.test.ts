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
  it('내용물 끝에 붙이고 shotscur를 1 늘린 새 문서를 돌려준다', () => {
    const container = bag({ contains: [apple], shotscur: 1 })
    const next = addToOwnedContainer(container, pear)

    expect(next).toEqual({ ...container, contains: [apple, pear], shotscur: 2 })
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
