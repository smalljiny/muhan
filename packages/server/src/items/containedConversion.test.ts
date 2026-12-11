import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { containedObjectSchema, objectSchema, type ContainedObject } from 'shared'
import { toContainedObject, toOwnedFromContained } from './containedConversion.js'
import { takeAllTransition, takeSingleTransition } from './flagTransitions.js'
import { toOwnedObject } from './toOwnedObject.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { ownedDocArb } from './itemArbitraries.testutil.js'
import { flagsHex, makeItem } from '../world/roomFixtures.testutil.js'
import { OCONTN, OHIDDN, OPERM2, OPERMT, OTEMPP } from '../world/hexFlags.js'

/**
 * 소유 문서 ↔ 내장 내용물 변환(스펙 §3.3 변환 표) — 넣기·꺼내기 경로.
 *
 * - `toContainedObject`: 소유 필드를 버리고 `contains`를 재귀 보존한다(소지·바닥 컨테이너에 넣기).
 * - `toOwnedFromContained`: 새 `_id`·character 소유 필드를 붙이고 꺼내기 전이를 쓴다(소지·착용
 *   컨테이너에서 꺼내기). throw 없이 `ToOwnedObjectResult`를 돌려준다.
 */

const CHAR_ID = 'char-1'
const NEW_ID = '65a1b2c3d4e5f60718293a4b'

function child(name: string, contains: ContainedObject[] = []): ContainedObject {
  return toContainedObject(makeObjectInstance({ name, contains }))
}

describe('toContainedObject', () => {
  it('소유 필드(_id·owner·slot·equipped·schemaVersion·objnum)를 버린다', () => {
    const c = toContainedObject(makeObjectInstance({ slot: 2, equipped: true }))
    for (const key of ['_id', 'owner', 'slot', 'equipped', 'schemaVersion', 'objnum']) {
      expect(Object.hasOwn(c, key)).toBe(false)
    }
  })

  it('contains를 재귀 보존하고 containedObjectSchema를 통과한다', () => {
    const doc = makeObjectInstance({
      flags: flagsHex(OCONTN),
      contains: [child('자식', [child('손자')])],
    })
    const c = toContainedObject(doc)
    expect(c.contains[0]?.name).toBe('자식')
    expect(c.contains[0]?.contains[0]?.name).toBe('손자')
    expect(c.contains).not.toBe(doc.contains)
    expect(containedObjectSchema.safeParse(c).success).toBe(true)
  })

  it('플래그를 바꾸지 않고 입력을 변형하지 않는다', () => {
    const flags = flagsHex(OTEMPP, OPERMT, OHIDDN)
    const doc = makeObjectInstance({ flags, keys: ['a'] })
    const snapshot = structuredClone(doc)
    const c = toContainedObject(doc)
    expect(c.flags).toBe(flags)
    expect(c.keys).not.toBe(doc.keys)
    expect(doc).toEqual(snapshot)
  })
})

describe('toOwnedFromContained', () => {
  function convert(contained: ContainedObject, transition = takeSingleTransition) {
    const result = toOwnedFromContained(contained, CHAR_ID, NEW_ID, transition)
    if (!result.ok) throw new Error(`변환 실패: ${String(result.error)}`)
    return result.doc
  }

  it('소유 필드를 붙이고 objectSchema를 통과한다', () => {
    const doc = convert(child('상자', [child('자식')]))
    expect(doc._id).toBe(NEW_ID)
    expect(doc.owner).toEqual({ type: 'character', id: CHAR_ID })
    expect(doc.slot).toBeNull()
    expect(doc.equipped).toBe(false)
    expect(doc.schemaVersion).toBe(2)
    expect(doc.contains[0]?.name).toBe('자식')
    expect(objectSchema.safeParse(doc).success).toBe(true)
  })

  it('단일 꺼내기 전이: OPERMT→OPERM2, OTEMPP·OHIDDN 유지', () => {
    const doc = convert({ ...child('검'), flags: flagsHex(OTEMPP, OPERMT, OHIDDN) })
    expect(doc.flags).toBe(flagsHex(OTEMPP, OPERM2, OHIDDN))
  })

  it('모두 꺼내기 전이: OTEMPP 해제 후 OPERMT→OPERM2, OHIDDN 유지', () => {
    const doc = convert(
      { ...child('검'), flags: flagsHex(OTEMPP, OPERMT, OHIDDN) },
      takeAllTransition,
    )
    expect(doc.flags).toBe(flagsHex(OPERM2, OHIDDN))
  })

  it('내용물 플래그는 바꾸지 않는다', () => {
    const childFlags = flagsHex(OPERMT, OTEMPP)
    const doc = convert(child('상자', [{ ...child('자식'), flags: childFlags }]))
    expect(doc.contains[0]?.flags).toBe(childFlags)
  })

  it('내용물에 type 15가 있으면 ok:false이고 throw하지 않는다', () => {
    const bad = child('상자', [{ ...child('글'), type: 15 }])
    expect(() => toOwnedFromContained(bad, CHAR_ID, NEW_ID, takeSingleTransition)).not.toThrow()
    expect(toOwnedFromContained(bad, CHAR_ID, NEW_ID, takeSingleTransition).ok).toBe(false)
  })

  it('빈 _id는 ok:false', () => {
    expect(toOwnedFromContained(child('돌'), CHAR_ID, '', takeSingleTransition).ok).toBe(false)
  })
})

describe('toOwnedObject — 전이 인자(바닥 컨테이너 내용물 → 소유 문서)', () => {
  it('넷째 인자로 단일 꺼내기 전이를 쓰면 OTEMPP·OHIDDN이 남는다', () => {
    const item = makeItem('1:0.0', '검', flagsHex(OTEMPP, OPERMT, OHIDDN))
    const result = toOwnedObject(item, CHAR_ID, NEW_ID, takeSingleTransition)
    expect(result.ok && result.doc.flags).toBe(flagsHex(OTEMPP, OPERM2, OHIDDN))
  })

  it('인자를 생략하면 줍기 전이다', () => {
    const item = makeItem('1:0', '검', flagsHex(OTEMPP, OPERMT, OHIDDN))
    const result = toOwnedObject(item, CHAR_ID, NEW_ID)
    expect(result.ok && result.doc.flags).toBe(flagsHex(OPERM2))
  })
})

describe('containedConversion — property', () => {
  it('전이 플래그 없는 소유 문서는 내장 → 소유 왕복에서 slot null·equipped false만 다르다', () => {
    fc.assert(
      fc.property(ownedDocArb, (d) => {
        const result = toOwnedFromContained(
          toContainedObject(d),
          d.owner.id,
          d._id,
          takeSingleTransition,
        )
        expect(result.ok).toBe(true)
        if (!result.ok) return
        expect(result.doc).toEqual({ ...d, slot: null, equipped: false })
      }),
    )
  })
})
