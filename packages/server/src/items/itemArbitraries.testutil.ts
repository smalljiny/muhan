import fc, { type Arbitrary } from 'fast-check'
import type { ContainedObject, ItemInstance, ObjectProperties, OwnedObject } from 'shared'
import { F_CLR, OHIDDN, OPERMT, OTEMPP } from '../world/hexFlags.js'

/**
 * 아이템 변환 property 테스트용 생성기(toFloorItem·containedConversion 공용).
 *
 * 모든 단계의 flags에서 전이 대상 비트(OTEMPP·OPERMT·OHIDDN)를 지운다 — 왕복 property가 전이 없이
 * 원본과 같아야 하기 때문이다. type은 저장 스키마 범위(0..14) 안에서만 만든다. 내장 내용물에 없는
 * 선택 필드 `objnum`은 만들지 않는다(플랜 리뷰 2회차 메모 6).
 */

const TRANSITION_BITS = [OTEMPP, OPERMT, OHIDDN]

/** 8바이트 소문자 hex flags — 전이 대상 비트는 지운다. */
const flagsArb: Arbitrary<string> = fc
  .array(fc.integer({ min: 0, max: 255 }), { minLength: 8, maxLength: 8 })
  .map((bytes) => bytes.map((b) => b.toString(16).padStart(2, '0')).join(''))
  .map((hex) => TRANSITION_BITS.reduce((acc, bit) => F_CLR(acc, bit), hex))

const smallInt = fc.integer({ min: -1000, max: 1000 })

const propertiesArb: Arbitrary<ObjectProperties> = fc.record({
  name: fc.string({ maxLength: 8 }),
  description: fc.string({ maxLength: 12 }),
  keys: fc.array(fc.string({ maxLength: 4 }), { maxLength: 3 }),
  type: fc.integer({ min: 0, max: 14 }),
  value: fc.integer({ min: 0, max: 100000 }),
  weight: smallInt,
  adjustment: smallInt,
  shotsmax: smallInt,
  shotscur: smallInt,
  ndice: smallInt,
  sdice: smallInt,
  pdice: smallInt,
  armor: smallInt,
  wearflag: smallInt,
  magicpower: smallInt,
  magicrealm: smallInt,
  special: smallInt,
  questnum: smallInt,
  flags: flagsArb,
  use_output: fc.string({ maxLength: 12 }),
})

/** 내장 내용물(재귀). depth 0이면 빈 contains. */
export function containedArb(depth: number): Arbitrary<ContainedObject> {
  const children: Arbitrary<ContainedObject[]> =
    depth <= 0 ? fc.constant([]) : fc.array(containedArb(depth - 1), { maxLength: 3 })
  return fc.tuple(propertiesArb, children).map(([props, contains]) => ({ ...props, contains }))
}

/** 바닥 아이템(재귀) — instanceId는 임의 문자열이다(property는 instanceId를 지우고 비교한다). */
export function floorItemArb(depth: number): Arbitrary<ItemInstance> {
  const children: Arbitrary<ItemInstance[]> =
    depth <= 0 ? fc.constant([]) : fc.array(floorItemArb(depth - 1), { maxLength: 3 })
  return fc
    .tuple(propertiesArb, fc.string({ minLength: 1, maxLength: 10 }), children)
    .map(([props, instanceId, contains]) => ({ instanceId, ...props, contains }))
}

/** 24자 16진 ObjectId 문자열. */
export const objectIdArb: Arbitrary<string> = fc
  .array(fc.integer({ min: 0, max: 15 }), { minLength: 24, maxLength: 24 })
  .map((digits) => digits.map((d) => d.toString(16)).join(''))

/** character 소유 문서(v2, objnum 없음) — slot·equipped는 임의 값이다. */
export const ownedDocArb: Arbitrary<OwnedObject> = fc
  .tuple(
    propertiesArb,
    objectIdArb,
    objectIdArb,
    fc.option(fc.integer({ min: 0, max: 20 }), { nil: null }),
    fc.boolean(),
    fc.array(containedArb(2), { maxLength: 3 }),
  )
  .map(([props, _id, ownerId, slot, equipped, contains]) => ({
    ...props,
    _id,
    owner: { type: 'character' as const, id: ownerId },
    slot,
    equipped,
    schemaVersion: 2 as const,
    contains,
  }))
