import { describe, expect, it } from 'vitest'

import {
  ASSASSIN,
  BARBARIAN,
  CARETAKER,
  FIGHTER,
  INVINCIBLE,
  PALADIN,
  RANGER,
  THIEF,
} from '../combat/constants.js'
import { ARMOR, ARMS, BODY, POTION, SHARP } from '../items/taxonomy.js'

import { judgeCompare, type CompareItem } from './compare.js'

// 직업 보정 대상이 아닌 직업(권법가) — 원본 차감 분기(command12.c:55-59)를 타지 않는다
const OTHER_CLASS = BARBARIAN

const armor = (wearflag: number, value: number): CompareItem => ({
  type: ARMOR,
  wearflag,
  armor: value,
  ndice: 0,
  sdice: 0,
  pdice: 0,
})

const weapon = (ndice: number, sdice: number, pdice: number): CompareItem => ({
  type: SHARP,
  wearflag: 0,
  armor: 0,
  ndice,
  sdice,
  pdice,
})

describe('judgeCompare — 방어구(command12.c:41-51)', () => {
  it.each([
    { name: 'BODY armor 15 → 30', item: armor(BODY, 15), minLevel: 30 },
    { name: 'BODY armor 14 → 누구나', item: armor(BODY, 14), minLevel: null },
    { name: '비BODY armor 6 → 30', item: armor(ARMS, 6), minLevel: 30 },
    { name: '비BODY armor 5 → 누구나', item: armor(ARMS, 5), minLevel: null },
  ])('$name', ({ item, minLevel }) => {
    expect(judgeCompare(item, FIGHTER)).toEqual({ kind: 'armor', minLevel })
  })
})

describe('judgeCompare — 무기(command12.c:53-74)', () => {
  it.each([
    { name: 'FIGHTER 3d8+0(24−7=17) → 51', item: weapon(3, 8, 0), cls: FIGHTER, minLevel: 51 },
    {
      name: 'FIGHTER 2d8+6(22−7=15) → 누구나',
      item: weapon(2, 8, 6),
      cls: FIGHTER,
      minLevel: null,
    },
    { name: 'THIEF 2d8+3(19−3=16) → 48', item: weapon(2, 8, 3), cls: THIEF, minLevel: 48 },
    { name: 'ASSASSIN 2d8+3(19−3=16) → 48', item: weapon(2, 8, 3), cls: ASSASSIN, minLevel: 48 },
    { name: 'PALADIN 2d8+2(18−2=16) → 48', item: weapon(2, 8, 2), cls: PALADIN, minLevel: 48 },
    { name: 'RANGER 2d8+2(18−2=16) → 48', item: weapon(2, 8, 2), cls: RANGER, minLevel: 48 },
    { name: '그 밖 직업 2d8+0=16 → 48', item: weapon(2, 8, 0), cls: OTHER_CLASS, minLevel: 48 },
    {
      name: '그 밖 직업 2d7+1=15 → 누구나',
      item: weapon(2, 7, 1),
      cls: OTHER_CLASS,
      minLevel: null,
    },
  ])('$name', ({ item, cls, minLevel }) => {
    expect(judgeCompare(item, cls)).toEqual({ kind: 'weapon', minLevel, perClass: null })
  })

  it.each([
    { name: 'INVINCIBLE', cls: INVINCIBLE },
    { name: 'CARETAKER', cls: CARETAKER },
  ])('$name 2d8+0=16 → 직업별 레벨', ({ cls }) => {
    expect(judgeCompare(weapon(2, 8, 0), cls)).toEqual({
      kind: 'weapon',
      minLevel: null,
      perClass: { fighter: 27, assassinThief: 39, paladinRanger: 42, others: 48 },
    })
  })

  it.each([
    { name: 'INVINCIBLE', cls: INVINCIBLE },
    { name: 'CARETAKER', cls: CARETAKER },
  ])('$name 2d7+1=15 → 누구나', ({ cls }) => {
    expect(judgeCompare(weapon(2, 7, 1), cls)).toEqual({
      kind: 'weapon',
      minLevel: null,
      perClass: null,
    })
  })
})

describe('judgeCompare — 무기·방어구 밖(command12.c:76-79)', () => {
  it.each([
    { name: 'ARMOR+1(물약)', type: POTION },
    { name: 'ARMOR+5', type: ARMOR + 5 },
  ])('$name → unsupported', ({ type }) => {
    expect(judgeCompare({ ...weapon(2, 8, 0), type }, FIGHTER)).toEqual({ kind: 'unsupported' })
  })
})
