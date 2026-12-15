import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { F_SET, OCURSE, OINVIS, PDINVI } from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { ARMOR, BODY, HEAD, LEGS, FEET } from './taxonomy.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { planRemoveAll, resolveRemove, REMOVE_REJECT_CODES, type RemoveInput } from './equip.js'

/**
 * `resolveRemove`·`planRemoveAll` — 오라클 `remove_obj`·`remove_all`(command3.c:487-590) 지목·저주 판정(스펙 §3.3,
 * D9, T-P4·T-P5). 이름 지목은 착용 슬롯 순서로 서수를 세고 OINVIS 게이트(PDINVI 예외)를 매칭 앞에 건다. id 지목과
 * `모두`는 게이트가 없다. 저주(OCURSE)는 단일 탈착을 막고 `모두`에서는 남는다.
 */

const CURSED = F_SET(NO_FLAGS, OCURSE)
const INVISIBLE = F_SET(NO_FLAGS, OINVIS)

/** 착용 방어구 — 슬롯은 wearflag-1. 인벤 배열 순서와 슬롯 순서를 일부러 엇갈리게 쓴다. */
function worn(id: string, name: string, wearflag: number, flags = NO_FLAGS): ObjectInstance {
  return makeObjectInstance({
    _id: id,
    name,
    keys: [name],
    type: ARMOR,
    wearflag,
    equipped: true,
    slot: wearflag - 1,
    flags,
  })
}

function unequipped(doc: ObjectInstance): ObjectInstance {
  return { ...doc, equipped: false, slot: null }
}

// 이름 '갑옷'을 공유하는 착용품 셋 — 배열 순서(FEET, BODY, LEGS)와 슬롯 순서(BODY, LEGS, FEET)가 다르다.
const FEET_ARMOR = worn('650000000000000000000e01', '갑옷', FEET)
const BODY_ARMOR = worn('650000000000000000000e02', '갑옷', BODY)
const LEGS_ARMOR = worn('650000000000000000000e03', '갑옷', LEGS)
const SPARE = makeObjectInstance({ _id: '650000000000000000000e04', name: '갑옷', keys: ['갑옷'] })

function input(overrides: Partial<RemoveInput> = {}): RemoveInput {
  return {
    inventory: [FEET_ARMOR, SPARE, BODY_ARMOR, LEGS_ARMOR],
    selector: { kind: 'name', query: '갑옷' },
    observerFlags: NO_FLAGS,
    ...overrides,
  }
}

describe('REMOVE_REJECT_CODES', () => {
  it('단일 미착용·저주와 모두 빈 결과 세 코드다', () => {
    expect(REMOVE_REJECT_CODES).toEqual(['not-worn', 'cursed', 'nothing-worn'])
  })
})

describe('resolveRemove — 이름 지목(슬롯 순서·가시성 게이트)', () => {
  it('서수 없이는 가장 낮은 슬롯 착용품을 벗긴다(미착용 소지품은 대상이 아니다)', () => {
    expect(resolveRemove(input())).toEqual({
      kind: 'removed',
      object: unequipped(BODY_ARMOR),
      target: BODY_ARMOR,
    })
  })

  it('서수는 인벤 배열 순서가 아니라 슬롯 순서로 센다', () => {
    const result = resolveRemove(input({ selector: { kind: 'name', query: '갑옷', ordinal: 3 } }))

    expect(result).toMatchObject({ kind: 'removed', target: FEET_ARMOR })
  })

  it('OINVIS 착용품은 PDINVI가 아니면 서수를 소모하지 않는다', () => {
    const hiddenBody = worn(BODY_ARMOR._id, '갑옷', BODY, INVISIBLE)
    const result = resolveRemove(
      input({
        inventory: [FEET_ARMOR, hiddenBody, LEGS_ARMOR],
        selector: { kind: 'name', query: '갑옷', ordinal: 1 },
      }),
    )

    expect(result).toMatchObject({ kind: 'removed', target: LEGS_ARMOR })
  })

  it('PDINVI 관찰자는 OINVIS 착용품도 서수에 센다', () => {
    const hiddenBody = worn(BODY_ARMOR._id, '갑옷', BODY, INVISIBLE)
    const result = resolveRemove(
      input({ inventory: [FEET_ARMOR, hiddenBody, LEGS_ARMOR], observerFlags: flagsHex(PDINVI) }),
    )

    expect(result).toMatchObject({ kind: 'removed', target: hiddenBody })
  })

  it('OINVIS 착용품 하나뿐이면 PDINVI 없이 not-worn이다', () => {
    const hiddenBody = worn(BODY_ARMOR._id, '갑옷', BODY, INVISIBLE)

    expect(resolveRemove(input({ inventory: [hiddenBody] }))).toEqual({
      kind: 'rejected',
      code: 'not-worn',
    })
  })

  it('맞는 착용품이 없으면 not-worn이다(미착용 소지품만 이름이 맞아도)', () => {
    expect(resolveRemove(input({ inventory: [SPARE] }))).toEqual({
      kind: 'rejected',
      code: 'not-worn',
    })
  })

  it('서수가 착용 후보 수를 넘으면 not-worn이다', () => {
    const result = resolveRemove(input({ selector: { kind: 'name', query: '갑옷', ordinal: 4 } }))

    expect(result).toEqual({ kind: 'rejected', code: 'not-worn' })
  })
})

describe('resolveRemove — id 지목(게이트 없음)', () => {
  it('착용품 _id로 벗긴다', () => {
    const result = resolveRemove(input({ selector: { kind: 'object', objectId: LEGS_ARMOR._id } }))

    expect(result).toEqual({ kind: 'removed', object: unequipped(LEGS_ARMOR), target: LEGS_ARMOR })
  })

  it('OINVIS 착용품도 PDINVI 없이 id로 벗긴다', () => {
    const hiddenBody = worn(BODY_ARMOR._id, '갑옷', BODY, INVISIBLE)
    const result = resolveRemove(
      input({ inventory: [hiddenBody], selector: { kind: 'object', objectId: hiddenBody._id } }),
    )

    expect(result).toMatchObject({ kind: 'removed', target: hiddenBody })
  })

  it('미착용 소지품 id나 없는 id는 not-worn이다', () => {
    for (const objectId of [SPARE._id, 'nope']) {
      expect(resolveRemove(input({ selector: { kind: 'object', objectId } }))).toEqual({
        kind: 'rejected',
        code: 'not-worn',
      })
    }
  })
})

describe('resolveRemove — 저주(OCURSE)', () => {
  it('지목한 착용품이 저주품이면 cursed이고 대상 문서를 싣는다', () => {
    const cursedBody = worn(BODY_ARMOR._id, '갑옷', BODY, CURSED)

    expect(resolveRemove(input({ inventory: [cursedBody, LEGS_ARMOR] }))).toEqual({
      kind: 'rejected',
      code: 'cursed',
      target: cursedBody,
    })
  })

  it('id 지목도 저주품이면 cursed다', () => {
    const cursedBody = worn(BODY_ARMOR._id, '갑옷', BODY, CURSED)
    const result = resolveRemove(
      input({ inventory: [cursedBody], selector: { kind: 'object', objectId: cursedBody._id } }),
    )

    expect(result).toMatchObject({ kind: 'rejected', code: 'cursed' })
  })

  it('입력 소지품을 변형하지 않는다', () => {
    const inventory = [FEET_ARMOR, SPARE, BODY_ARMOR, LEGS_ARMOR]
    const snapshot = structuredClone(inventory)

    resolveRemove(input({ inventory }))

    expect(inventory).toEqual(snapshot)
  })
})

describe('planRemoveAll', () => {
  it('저주 아닌 착용품 전부를 슬롯 순서로 미착용 문서(새 객체)로 돌려준다', () => {
    const inventory = [FEET_ARMOR, SPARE, BODY_ARMOR, LEGS_ARMOR]

    expect(planRemoveAll(inventory)).toEqual([
      unequipped(BODY_ARMOR),
      unequipped(LEGS_ARMOR),
      unequipped(FEET_ARMOR),
    ])
    expect(inventory[0]).toBe(FEET_ARMOR)
    expect(FEET_ARMOR.equipped).toBe(true)
  })

  it('저주품은 남긴다', () => {
    const cursedLegs = worn(LEGS_ARMOR._id, '갑옷', LEGS, CURSED)

    expect(planRemoveAll([FEET_ARMOR, cursedLegs, BODY_ARMOR])).toEqual([
      unequipped(BODY_ARMOR),
      unequipped(FEET_ARMOR),
    ])
  })

  it('저주품만 착용했으면 빈 목록이다', () => {
    const cursedHelmet = worn('650000000000000000000e05', '투구', HEAD, CURSED)

    expect(planRemoveAll([cursedHelmet, SPARE])).toEqual([])
  })

  it('착용품이 없으면 빈 목록이다', () => {
    expect(planRemoveAll([SPARE])).toEqual([])
    expect(planRemoveAll([])).toEqual([])
  })

  it('OINVIS 착용품도 벗긴다(가시성 게이트 없음)', () => {
    const hiddenBody = worn(BODY_ARMOR._id, '갑옷', BODY, INVISIBLE)

    expect(planRemoveAll([hiddenBody])).toEqual([unequipped(hiddenBody)])
  })
})
