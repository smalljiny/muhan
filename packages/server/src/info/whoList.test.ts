import { describe, expect, it } from 'vitest'

import { DM, SUB_DM } from '../combat/constants.js'
import { F_SET, PBLIND, PDINVI, PDMINV, PHIDDN, PINVIS } from '../world/hexFlags.js'

import {
  findWhoTarget,
  isFoundByWhois,
  isListedInWho,
  isMarkedInWho,
  whoLayout,
  type WhoObserver,
  type WhoTarget,
} from './whoList.js'

const ZERO = '0000000000000000'
function flagsWith(...bits: readonly number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), ZERO)
}

// 운영자 아래 직업(class 10) — SUB_DM 예외를 받지 않는 가장 높은 직업
const BELOW_SUB_DM = SUB_DM - 1

const observer = (cls: number, ...bits: readonly number[]): WhoObserver => ({
  id: 'observer',
  class: cls,
  flags: flagsWith(...bits),
})

const target = (...bits: readonly number[]): WhoTarget => ({
  id: 'target',
  flags: flagsWith(...bits),
})

describe('isListedInWho — 누구 가시성(command5.c:430-437)', () => {
  it('대상 PDMINV는 class < SUB_DM 관찰자에게 숨는다', () => {
    expect(isListedInWho(observer(BELOW_SUB_DM), target(PDMINV))).toBe(false)
  })

  it.each([
    { name: 'SUB_DM', cls: SUB_DM },
    { name: 'DM', cls: DM },
  ])('대상 PDMINV도 관찰자 class $name 에게는 보인다', ({ cls }) => {
    expect(isListedInWho(observer(cls), target(PDMINV))).toBe(true)
  })

  it('관찰자 본인이 PDMINV이고 class < SUB_DM이면 본인도 숨는다(본인 예외 없음, c5:433)', () => {
    const self: WhoObserver = { id: 'me', class: BELOW_SUB_DM, flags: flagsWith(PDMINV) }
    expect(isListedInWho(self, { id: 'me', flags: self.flags })).toBe(false)
  })

  it('대상 PINVIS + 관찰자 PDINVI 없음 + class < SUB_DM + 타인 → 숨는다', () => {
    expect(isListedInWho(observer(BELOW_SUB_DM), target(PINVIS))).toBe(false)
  })

  it('대상 PINVIS도 관찰자에게 PDINVI가 있으면 보인다', () => {
    expect(isListedInWho(observer(BELOW_SUB_DM, PDINVI), target(PINVIS))).toBe(true)
  })

  it('대상 PINVIS도 관찰자 class ≥ SUB_DM이면 보인다', () => {
    expect(isListedInWho(observer(SUB_DM), target(PINVIS))).toBe(true)
  })

  it('PINVIS 대상이 관찰자 본인이면 보인다(c5:437 본인 예외)', () => {
    const self: WhoObserver = { id: 'me', class: 1, flags: flagsWith(PINVIS) }
    expect(isListedInWho(self, { id: 'me', flags: self.flags })).toBe(true)
  })

  it('대상 PHIDDN만 있으면 보인다(은신은 보지 않는다)', () => {
    expect(isListedInWho(observer(1), target(PHIDDN))).toBe(true)
  })

  it('플래그 없는 대상은 보인다', () => {
    expect(isListedInWho(observer(1), target())).toBe(true)
  })
})

describe('isFoundByWhois — 사용자검색 거부(command5.c:520-521)', () => {
  it.each([
    { name: '일반 관찰자', flags: flagsWith() },
    { name: 'PDINVI 관찰자', flags: flagsWith(PDINVI) },
  ])('대상 PDMINV는 $name 에게 찾히지 않는다', ({ flags }) => {
    expect(isFoundByWhois(flags, flagsWith(PDMINV))).toBe(false)
  })

  it('관찰자 PBLIND면 찾지 못한다', () => {
    expect(isFoundByWhois(flagsWith(PBLIND), flagsWith())).toBe(false)
  })

  it('대상 PINVIS + 관찰자 PDINVI 없음 → 찾지 못한다(본인 예외 없음)', () => {
    expect(isFoundByWhois(flagsWith(PINVIS), flagsWith(PINVIS))).toBe(false)
  })

  it('대상 PINVIS도 관찰자 PDINVI가 있으면 찾는다', () => {
    expect(isFoundByWhois(flagsWith(PDINVI), flagsWith(PINVIS))).toBe(true)
  })

  it('대상 PHIDDN만 있으면 찾는다', () => {
    expect(isFoundByWhois(flagsWith(), flagsWith(PHIDDN))).toBe(true)
  })
})

describe('isMarkedInWho — (*) 표시(command5.c:441-442)', () => {
  it.each([
    { name: 'PDMINV', bits: [PDMINV], expected: true },
    { name: 'PINVIS', bits: [PINVIS], expected: true },
    { name: 'PHIDDN만', bits: [PHIDDN], expected: false },
    { name: '없음', bits: [], expected: false },
  ])('$name → $expected', ({ bits, expected }) => {
    expect(isMarkedInWho(flagsWith(...bits))).toBe(expected)
  })
})

describe('whoLayout — 압축 판정(command5.c:390)', () => {
  it.each([
    { total: 30, long: false, expected: 'wide' },
    { total: 31, long: false, expected: 'compact' },
    { total: 31, long: true, expected: 'wide' },
    { total: 0, long: false, expected: 'wide' },
  ] as const)('($total, $long) → $expected', ({ total, long, expected }) => {
    expect(whoLayout(total, long)).toBe(expected)
  })
})

describe('findWhoTarget — 이름 찾기(player.c:1291 find_who)', () => {
  interface Entry {
    readonly name: string
    readonly tag: string
  }
  const nameOf = (e: Entry): string => e.name
  const entries: readonly Entry[] = [
    { name: 'Bob', tag: 'b' },
    { name: 'Alice', tag: 'a1' },
    { name: '홍길동', tag: 'h' },
    { name: 'alice', tag: 'a2' },
  ]

  it.each(['alice', 'ALICE', 'Alice'])(
    '%s 로 Alice를 찾는다(ASCII 대소문자 무시, 첫 일치)',
    (name) => {
      expect(findWhoTarget(entries, name, nameOf)?.tag).toBe('a1')
    },
  )

  it('접두만 맞으면 찾지 못한다', () => {
    expect(findWhoTarget(entries, 'Ali', nameOf)).toBeUndefined()
  })

  it('한글 이름은 완전 일치로 찾는다', () => {
    expect(findWhoTarget(entries, '홍길동', nameOf)?.tag).toBe('h')
    expect(findWhoTarget(entries, '홍길', nameOf)).toBeUndefined()
  })

  it('ASCII 밖 문자는 접지 않는다', () => {
    // 'İ'(U+0130)는 toLowerCase로 'i̇'가 되지만 P4는 A-Z만 접는다
    const list: readonly Entry[] = [{ name: 'i̇x', tag: 'x' }]
    expect(findWhoTarget(list, 'İX', nameOf)).toBeUndefined()
  })

  it('빈 배열이면 undefined', () => {
    expect(findWhoTarget([], 'alice', nameOf)).toBeUndefined()
  })

  it('입력 배열을 바꾸지 않는다', () => {
    const copy = [...entries]
    findWhoTarget(entries, 'bob', nameOf)
    expect(entries).toEqual(copy)
  })
})
