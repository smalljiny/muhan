import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { ContainedObject, ItemInstance } from 'shared'
import { floorInstanceIdOf, toFloorItem } from './toFloorItem.js'
import { toOwnedObject } from './toOwnedObject.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { floorItemArb, objectIdArb } from './itemArbitraries.testutil.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { F_ISSET, OCONTN, OHIDDN, OPERM2, OPERMT, OTEMPP } from '../world/hexFlags.js'

/**
 * toFloorItem — 소유 문서(또는 내장 내용물) → 바닥 아이템(스펙 §3.3 변환 표, D6).
 *
 * 최상위 instanceId는 인자 그대로(`drop:<_id>`), 내용물은 `<최상위>:<경로>`이고 경로는
 * `world/itemInstance.ts` `toItemInstance`의 점 경로 관례(`0`, `0.1`)를 따른다. 플래그는 바꾸지 않는다.
 */

const OBJECT_ID = '65a1b2c3d4e5f60718293a4b'

/** 입력 불변 검사용 — 객체·배열을 재귀로 얼린다. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

/** 바닥 아이템 트리에서 instanceId를 재귀로 지운다 — 왕복 비교용. */
function stripInstanceIds(item: ItemInstance): unknown {
  const { instanceId: _instanceId, contains, ...rest } = item
  return { ...rest, contains: contains.map(stripInstanceIds) }
}

function contained(name: string, contains: ContainedObject[] = []): ContainedObject {
  const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = makeObjectInstance({
    name,
  })
  void [_id, owner, slot, equipped, schemaVersion, objnum]
  return { ...props, contains }
}

describe('floorInstanceIdOf', () => {
  it('drop:<_id>를 돌려준다', () => {
    expect(floorInstanceIdOf(OBJECT_ID)).toBe(`drop:${OBJECT_ID}`)
  })

  it('ObjectId 24자 기준 64자 이하다', () => {
    expect(floorInstanceIdOf(OBJECT_ID).length).toBeLessThanOrEqual(64)
  })
})

describe('toFloorItem — instanceId 경로', () => {
  const doc = makeObjectInstance({
    _id: OBJECT_ID,
    flags: flagsHex(OCONTN),
    contains: [contained('자식0', [contained('손자0'), contained('손자1')]), contained('자식1')],
  })
  const item = toFloorItem(doc, floorInstanceIdOf(doc._id))

  it('최상위는 drop:<_id>', () => {
    expect(item.instanceId).toBe(`drop:${OBJECT_ID}`)
  })

  it('내용물은 drop:<_id>:<인덱스>', () => {
    expect(item.contains.map((c) => c.instanceId)).toEqual([
      `drop:${OBJECT_ID}:0`,
      `drop:${OBJECT_ID}:1`,
    ])
  })

  it('중첩 내용물은 점 경로(drop:<_id>:0.1)', () => {
    expect(item.contains[0]?.contains.map((c) => c.instanceId)).toEqual([
      `drop:${OBJECT_ID}:0.0`,
      `drop:${OBJECT_ID}:0.1`,
    ])
  })

  it('내장 내용물을 입력으로 받아도 같은 규칙을 쓴다', () => {
    const fromContained = toFloorItem(contained('상자', [contained('자식')]), 'drop:abc')
    expect(fromContained.instanceId).toBe('drop:abc')
    expect(fromContained.contains[0]?.instanceId).toBe('drop:abc:0')
  })
})

describe('toFloorItem — 필드', () => {
  it('소유 필드(_id·owner·slot·equipped·schemaVersion·objnum)를 싣지 않는다', () => {
    const item = toFloorItem(makeObjectInstance({ _id: OBJECT_ID, slot: 3, equipped: true }), 'x')
    for (const key of ['_id', 'owner', 'slot', 'equipped', 'schemaVersion', 'objnum']) {
      expect(Object.hasOwn(item, key)).toBe(false)
    }
  })

  it('속성을 그대로 복사하고 keys는 참조를 분리한다', () => {
    const doc = makeObjectInstance({ keys: ['검', '장검'], weight: 7, value: 30, type: 1 })
    const item = toFloorItem(doc, 'x')
    expect(item.keys).toEqual(['검', '장검'])
    expect(item.keys).not.toBe(doc.keys)
    expect(item.weight).toBe(7)
    expect(item.value).toBe(30)
    expect(item.type).toBe(1)
  })

  it('use_output을 최상위와 내용물에 보존한다(바닥 투입)', () => {
    const child = { ...contained('열쇠'), use_output: '용의 울음소리' }
    const doc = makeObjectInstance({ use_output: ' ', contains: [child] })
    const item = toFloorItem(doc, 'x')
    expect(item.use_output).toBe(' ')
    expect(item.contains[0]?.use_output).toBe('용의 울음소리')
  })

  it('플래그를 바꾸지 않는다(OTEMPP·OPERMT·OHIDDN 포함, 내용물 포함)', () => {
    const flags = flagsHex(OTEMPP, OPERMT, OHIDDN, OPERM2)
    const doc = makeObjectInstance({ flags, contains: [{ ...contained('자식'), flags }] })
    const item = toFloorItem(doc, 'x')
    expect(item.flags).toBe(flags)
    expect(item.contains[0]?.flags).toBe(flags)
  })

  it('입력을 변형하지 않는다(얼린 입력에서도 동작)', () => {
    const doc = deepFreeze(
      makeObjectInstance({ keys: ['a'], contains: [contained('자식', [contained('손자')])] }),
    )
    const snapshot = structuredClone(doc)
    const item = toFloorItem(doc, 'x')
    expect(doc).toEqual(snapshot)
    expect(item.contains).not.toBe(doc.contains)
  })
})

describe('toFloorItem — 전이 플래그가 있는 바닥 아이템의 줍기·버리기 왕복', () => {
  it('OTEMPP·OPERMT·OHIDDN은 줍기 전이 결과로 바뀌어 돌아온다(최상위만)', () => {
    const flags = flagsHex(OTEMPP, OPERMT, OHIDDN, OCONTN)
    const childFlags = flagsHex(OHIDDN)
    const floor: ItemInstance = {
      ...toFloorItem(makeObjectInstance({ flags }), '1:0'),
      contains: [{ ...toFloorItem(contained('자식'), '1:0.0'), flags: childFlags }],
    }
    const owned = toOwnedObject(floor, 'char-1', OBJECT_ID)
    if (!owned.ok) throw new Error('변환 실패')
    const back = toFloorItem(owned.doc, floorInstanceIdOf(OBJECT_ID))
    expect(back.flags).toBe(flagsHex(OPERM2, OCONTN))
    expect(F_ISSET(back.flags, OHIDDN)).toBe(false)
    expect(back.contains[0]?.flags).toBe(childFlags)
  })
})

describe('toFloorItem — property', () => {
  it('전이 플래그 없는 바닥 아이템은 줍기 → 버리기 왕복에서 instanceId 외에 같다', () => {
    fc.assert(
      fc.property(floorItemArb(2), objectIdArb, (x, id) => {
        const owned = toOwnedObject(x, 'char-1', id)
        expect(owned.ok).toBe(true)
        if (!owned.ok) return
        const back = toFloorItem(owned.doc, 'drop:' + id)
        expect(stripInstanceIds(back)).toEqual(stripInstanceIds(x))
        expect(back.instanceId.length).toBeLessThanOrEqual(64)
      }),
    )
  })
})
