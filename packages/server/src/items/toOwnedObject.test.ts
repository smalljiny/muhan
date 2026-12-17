import { describe, it, expect } from 'vitest'
import { objectSchema, type ItemInstance } from 'shared'
import { toOwnedObject } from './toOwnedObject.js'
import { flagsHex, makeItem, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import {
  F_ISSET,
  OCONTN,
  OHIDDN,
  OINVIS,
  OPERM2,
  OPERMT,
  OTEMPP,
  OWTLES,
} from '../world/hexFlags.js'

/**
 * toOwnedObject — 바닥 아이템 → 소유 문서(v2) 변환(스펙 §3.4). 오라클 `get` 성공 처리 순서대로
 * 최상위 플래그를 바꾸고, 결과를 objectSchema로 재귀 검증해 throw 없는 결과 타입으로 돌려준다.
 */

const CHAR_ID = 'char-1'
const NEW_ID = '65a1b2c3d4e5f60718293a4b'

/** 성공 결과의 문서를 꺼낸다 — 실패면 테스트를 깨뜨린다. */
function convert(item: ItemInstance, id = NEW_ID) {
  const result = toOwnedObject(item, CHAR_ID, id)
  if (!result.ok) throw new Error(`변환 실패: ${String(result.error)}`)
  return result.doc
}

describe('toOwnedObject — 플래그 전이(최상위)', () => {
  it('OTEMPP면 OPERM2·OTEMPP를 해제한다', () => {
    const doc = convert(makeItem('i', '횃불', flagsHex(OTEMPP, OPERM2)))
    expect(F_ISSET(doc.flags, OTEMPP)).toBe(false)
    expect(F_ISSET(doc.flags, OPERM2)).toBe(false)
  })

  it('OTEMPP가 없으면 OPERM2를 건드리지 않는다', () => {
    const doc = convert(makeItem('i', '부적', flagsHex(OPERM2)))
    expect(F_ISSET(doc.flags, OPERM2)).toBe(true)
  })

  it('OPERMT면 OPERM2를 설정하고 OPERMT를 해제한다', () => {
    const doc = convert(makeItem('i', '검', flagsHex(OPERMT)))
    expect(F_ISSET(doc.flags, OPERMT)).toBe(false)
    expect(F_ISSET(doc.flags, OPERM2)).toBe(true)
  })

  it('OTEMPP와 OPERMT가 함께면 순서대로 적용돼 OPERM2가 남는다', () => {
    const doc = convert(makeItem('i', '검', flagsHex(OTEMPP, OPERMT)))
    expect(F_ISSET(doc.flags, OTEMPP)).toBe(false)
    expect(F_ISSET(doc.flags, OPERMT)).toBe(false)
    expect(F_ISSET(doc.flags, OPERM2)).toBe(true)
  })

  it('OHIDDN을 해제한다', () => {
    const doc = convert(makeItem('i', '숨은반지', flagsHex(OHIDDN)))
    expect(F_ISSET(doc.flags, OHIDDN)).toBe(false)
  })

  it('전이 대상이 아닌 비트(OINVIS·OCONTN·OWTLES)는 보존한다', () => {
    const doc = convert(makeItem('i', '자루', flagsHex(OINVIS, OCONTN, OWTLES, OHIDDN)))
    expect(doc.flags).toBe(flagsHex(OINVIS, OCONTN, OWTLES))
  })

  it('내용물 플래그는 바꾸지 않는다(손자 포함)', () => {
    const grandFlags = flagsHex(OHIDDN, OPERMT)
    const childFlags = flagsHex(OTEMPP, OPERM2, OHIDDN)
    const grandchild = makeItem('g', '손자', grandFlags)
    const child = makeItem('c', '자식', childFlags, [grandchild])
    const doc = convert(makeItem('r', '상자', flagsHex(OCONTN, OHIDDN), [child]))
    expect(doc.contains[0]?.flags).toBe(childFlags)
    expect(doc.contains[0]?.contains[0]?.flags).toBe(grandFlags)
  })
})

describe('toOwnedObject — 문서 형태', () => {
  it('주어진 _id·character owner·slot null·equipped false·schemaVersion 2, objnum 키 없음', () => {
    const doc = convert(makeItem('i', '돌', NO_FLAGS, [], { weight: 3 }))
    expect(doc._id).toBe(NEW_ID)
    expect(doc.owner).toEqual({ type: 'character', id: CHAR_ID })
    expect(doc.slot).toBeNull()
    expect(doc.equipped).toBe(false)
    expect(doc.schemaVersion).toBe(2)
    expect(Object.hasOwn(doc, 'objnum')).toBe(false)
    expect(Object.hasOwn(doc, 'instanceId')).toBe(false)
  })

  it('속성을 그대로 복사하고 keys는 참조를 분리한다', () => {
    const item = makeItem('i', '장검', NO_FLAGS, [], {
      description: '날 선 검',
      keys: ['장검', '검'],
      type: 1,
      value: 120,
      weight: 8,
      adjustment: 2,
      shotsmax: 5,
      shotscur: 4,
      ndice: 2,
      sdice: 6,
      pdice: 1,
      armor: 3,
      wearflag: 17,
      magicpower: 7,
      magicrealm: 2,
      special: 1,
      questnum: 0,
      use_output: '찰칵 열렸다.',
    })
    const doc = convert(item)
    const { instanceId: _instanceId, contains: _contains, ...props } = item
    const {
      _id,
      owner: _o,
      slot: _s,
      equipped: _e,
      schemaVersion: _v,
      contains: _c,
      ...docProps
    } = doc
    expect(_id).toBe(NEW_ID)
    expect(docProps).toEqual(props)
    expect(doc.keys).not.toBe(item.keys)
  })

  it('contains를 재귀로 보존한다(ContainedObject — instanceId·소유 필드 없음)', () => {
    const grandchild = makeItem('g', '손자', NO_FLAGS, [], { weight: 1 })
    const child = makeItem('c', '자식', NO_FLAGS, [grandchild], { weight: 2 })
    const doc = convert(makeItem('r', '상자', flagsHex(OCONTN), [child], { shotscur: 1 }))
    expect(doc.contains).toHaveLength(1)
    const [convertedChild] = doc.contains
    expect(convertedChild?.name).toBe('자식')
    expect(convertedChild?.weight).toBe(2)
    expect(convertedChild && Object.hasOwn(convertedChild, 'instanceId')).toBe(false)
    expect(convertedChild && Object.hasOwn(convertedChild, '_id')).toBe(false)
    expect(convertedChild?.contains[0]?.name).toBe('손자')
    expect(convertedChild?.contains[0]?.contains).toEqual([])
  })

  it('use_output을 최상위와 내용물(손자 포함)에 보존한다(줍기·꺼내기 경로)', () => {
    const grandchild = makeItem('g', '손자', NO_FLAGS, [], { use_output: ' ' })
    const child = makeItem('c', '열쇠', NO_FLAGS, [grandchild], { use_output: '용의 울음소리' })
    const doc = convert(
      makeItem('r', '상자', flagsHex(OCONTN), [child], { use_output: '상자 문구' }),
    )
    expect(doc.use_output).toBe('상자 문구')
    expect(doc.contains[0]?.use_output).toBe('용의 울음소리')
    expect(doc.contains[0]?.contains[0]?.use_output).toBe(' ')
  })

  it('결과가 objectSchema(v2)를 통과한다', () => {
    const doc = convert(makeItem('r', '상자', flagsHex(OCONTN), [makeItem('c', '자식')]))
    expect(objectSchema.safeParse(doc).success).toBe(true)
  })
})

describe('toOwnedObject — 검증 실패', () => {
  it('내용물에 type 15가 있으면 ok:false이고 입력 아이템은 불변이다', () => {
    const badChild = makeItem('c', '게시판글', NO_FLAGS, [], { type: 15 })
    const item = makeItem('r', '상자', flagsHex(OCONTN, OHIDDN, OPERMT), [badChild])
    const snapshot = structuredClone(item)
    const result = toOwnedObject(item, CHAR_ID, NEW_ID)
    expect(result.ok).toBe(false)
    expect(item).toEqual(snapshot)
  })

  it('최상위 type 15도 ok:false', () => {
    expect(toOwnedObject(makeItem('i', '글', NO_FLAGS, [], { type: 15 }), CHAR_ID, NEW_ID).ok).toBe(
      false,
    )
  })

  it('빈 _id·빈 characterId는 ok:false', () => {
    const item = makeItem('i', '돌')
    expect(toOwnedObject(item, CHAR_ID, '').ok).toBe(false)
    expect(toOwnedObject(item, '', NEW_ID).ok).toBe(false)
  })

  it('throw하지 않는다', () => {
    expect(() =>
      toOwnedObject(makeItem('i', '글', 'zz', [], { type: 99 }), CHAR_ID, NEW_ID),
    ).not.toThrow()
  })
})

describe('toOwnedObject — 불변성', () => {
  it('성공 경로에서도 입력 아이템을 변형하지 않는다', () => {
    const item = makeItem('r', '상자', flagsHex(OPERMT, OHIDDN, OTEMPP), [
      makeItem('c', '자식', flagsHex(OHIDDN)),
    ])
    const snapshot = structuredClone(item)
    const doc = convert(item)
    expect(item).toEqual(snapshot)
    expect(doc.contains).not.toBe(item.contains)
  })
})
