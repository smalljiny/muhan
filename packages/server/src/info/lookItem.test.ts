import { describe, expect, it } from 'vitest'

import {
  ARMOR,
  BLUNT,
  CONTAINER,
  KEY,
  LIGHTSOURCE,
  MISC,
  MISSILE,
  POLE,
  POTION,
  SHARP,
  THRUST,
  WAND,
} from '../items/taxonomy.js'
import {
  F_SET,
  OCONTN,
  OEVILO,
  OGOODO,
  OHIDDN,
  OINVIS,
  OSCENE,
  PDINVI,
  PKNOWA,
} from '../world/hexFlags.js'
import { judgeLookItem, type LookItemInput } from './lookItem.js'

const NO_FLAGS = '0000000000000000'

function flagsOf(...bits: number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), NO_FLAGS)
}

// 판정과 무관한 기본값 — 무기·내구도 판정에 걸리지 않도록 MISC·내구도 0으로 둔다.
function makeItem(overrides: Partial<LookItemInput> = {}): LookItemInput {
  return {
    description: '낡은 물건이다.',
    type: MISC,
    flags: NO_FLAGS,
    shotscur: 0,
    shotsmax: 0,
    contains: [],
    ...overrides,
  }
}

describe('judgeLookItem — 묘사(command2.c:121-124)', () => {
  it('원문 묘사를 그대로 싣는다', () => {
    expect(judgeLookItem(makeItem(), NO_FLAGS).description).toBe('낡은 물건이다.')
  })

  it('빈 묘사는 빈 문자열 그대로 둔다(대체 문구는 클라이언트 몫)', () => {
    expect(judgeLookItem(makeItem({ description: '' }), NO_FLAGS).description).toBe('')
  })
})

describe('judgeLookItem — 광채(command2.c:126-131)', () => {
  it.each([
    { label: 'PKNOWA 없음·OGOODO', observer: NO_FLAGS, item: [OGOODO], good: false, evil: false },
    { label: 'PKNOWA 없음·OEVILO', observer: NO_FLAGS, item: [OEVILO], good: false, evil: false },
    { label: 'PKNOWA·OGOODO', observer: flagsOf(PKNOWA), item: [OGOODO], good: true, evil: false },
    { label: 'PKNOWA·OEVILO', observer: flagsOf(PKNOWA), item: [OEVILO], good: false, evil: true },
    {
      label: 'PKNOWA·OGOODO+OEVILO',
      observer: flagsOf(PKNOWA),
      item: [OGOODO, OEVILO],
      good: true,
      evil: true,
    },
    {
      label: 'PKNOWA·광채 비트 없음',
      observer: flagsOf(PKNOWA),
      item: [],
      good: false,
      evil: false,
    },
  ])('$label → good $good, evil $evil', ({ observer, item, good, evil }) => {
    const result = judgeLookItem(makeItem({ flags: flagsOf(...item) }), observer)
    expect(result.goodGlow).toBe(good)
    expect(result.evilGlow).toBe(evil)
  })
})

describe('judgeLookItem — 내용물(command2.c:133-138, object.c:174 list_obj)', () => {
  const contains = [
    { name: '사과', flags: NO_FLAGS },
    { name: '투명 반지', flags: flagsOf(OINVIS) },
    { name: '숨은 쪽지', flags: flagsOf(OHIDDN) },
    { name: '배경 장식', flags: flagsOf(OSCENE) },
    { name: '사과', flags: NO_FLAGS },
  ]

  it('비컨테이너(OCONTN 없음)는 null이다', () => {
    expect(judgeLookItem(makeItem({ contains }), NO_FLAGS).contents).toBeNull()
  })

  it('빈 컨테이너는 빈 배열이다', () => {
    const item = makeItem({ type: CONTAINER, flags: flagsOf(OCONTN) })
    expect(judgeLookItem(item, NO_FLAGS).contents).toEqual([])
  })

  it('PDINVI 없는 관찰자에게는 OINVIS·OHIDDN·OSCENE을 빼고 묶지 않는다', () => {
    const item = makeItem({ type: CONTAINER, flags: flagsOf(OCONTN), contains })
    expect(judgeLookItem(item, NO_FLAGS).contents).toEqual(['사과', '사과'])
  })

  it('PDINVI 관찰자에게는 OINVIS가 보이고 OHIDDN·OSCENE은 여전히 빠진다', () => {
    const item = makeItem({ type: CONTAINER, flags: flagsOf(OCONTN), contains })
    expect(judgeLookItem(item, flagsOf(PDINVI)).contents).toEqual(['사과', '투명 반지', '사과'])
  })
})

describe('judgeLookItem — 무기 종류(command2.c:140-149)', () => {
  it.each([
    { type: SHARP, weaponClass: 'sharp' },
    { type: THRUST, weaponClass: 'thrust' },
    { type: BLUNT, weaponClass: 'blunt' },
    { type: POLE, weaponClass: 'pole' },
    { type: MISSILE, weaponClass: 'missile' },
    { type: ARMOR, weaponClass: null },
    { type: POTION, weaponClass: null },
    { type: MISC, weaponClass: null },
  ])('type $type → $weaponClass', ({ type, weaponClass }) => {
    expect(judgeLookItem(makeItem({ type, shotscur: 5 }), NO_FLAGS).weaponClass).toBe(weaponClass)
  })
})

describe('judgeLookItem — 내구도(command2.c:151-158)', () => {
  // shotsmax 25 → trunc(25/10) = 2.
  it.each([
    { shotscur: 0, condition: 'broken' },
    { shotscur: -1, condition: 'broken' },
    { shotscur: 1, condition: 'worn' },
    { shotscur: 2, condition: 'worn' },
    { shotscur: 3, condition: null },
    { shotscur: 25, condition: null },
  ])('무기 shotscur $shotscur / 25 → $condition', ({ shotscur, condition }) => {
    const item = makeItem({ type: SHARP, shotscur, shotsmax: 25 })
    expect(judgeLookItem(item, NO_FLAGS).condition).toBe(condition)
  })

  it.each([ARMOR, LIGHTSOURCE, WAND, KEY, MISSILE])('대상 type %i은 판정한다', (type) => {
    expect(judgeLookItem(makeItem({ type, shotscur: 0, shotsmax: 10 }), NO_FLAGS).condition).toBe(
      'broken',
    )
  })

  it.each([POTION, CONTAINER, MISC])('비대상 type %i은 shotscur 0이어도 null이다', (type) => {
    expect(
      judgeLookItem(makeItem({ type, shotscur: 0, shotsmax: 10 }), NO_FLAGS).condition,
    ).toBeNull()
  })

  it('shotsmax가 10 미만이면 문턱 0이라 shotscur 1은 정상이다', () => {
    const item = makeItem({ type: ARMOR, shotscur: 1, shotsmax: 9 })
    expect(judgeLookItem(item, NO_FLAGS).condition).toBeNull()
  })
})
