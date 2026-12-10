import { describe, it, expect } from 'vitest'
import { F_SET, PDINVI, PDMINV, PHIDDN, PINVIS } from './hexFlags.js'
import { detectsInvisible, isHiddenFrom, isInvisibleTo } from './occupantVisibility.js'

/**
 * 점유자 가시성 판정(스펙 §3.9) — `isInvisibleTo`는 투명(PINVIS, 관찰자 PDINVI 예외)만,
 * `isHiddenFrom`은 은신(PHIDDN)까지 본다. 본인은 항상 보이고 PDMINV는 범위 밖이다(#129).
 */

const NONE = ''
const INVIS = F_SET(NONE, PINVIS)
const HIDDEN = F_SET(NONE, PHIDDN)
const DETECT = F_SET(NONE, PDINVI)
const DM_INVIS = F_SET(NONE, PDMINV)

describe('isInvisibleTo', () => {
  it.each([
    ['투명 점유자 × 감지 없는 관찰자', INVIS, NONE, true],
    ['투명 점유자 × 감지 관찰자', INVIS, DETECT, false],
    ['보통 점유자 × 감지 없는 관찰자', NONE, NONE, false],
    ['보통 점유자 × 감지 관찰자', NONE, DETECT, false],
  ])('%s → %s', (_label, occupant, observer, expected) => {
    expect(isInvisibleTo(occupant, observer, 'occ', 'obs')).toBe(expected)
  })

  it('본인은 투명해도 자기에게 보인다', () => {
    expect(isInvisibleTo(INVIS, INVIS, 'me', 'me')).toBe(false)
  })

  it('은신(PHIDDN)은 보지 않는다', () => {
    expect(isInvisibleTo(HIDDEN, NONE, 'occ', 'obs')).toBe(false)
  })

  it('DM 투명(PDMINV)은 무시한다', () => {
    expect(isInvisibleTo(DM_INVIS, NONE, 'occ', 'obs')).toBe(false)
  })
})

describe('isHiddenFrom', () => {
  it.each([
    ['투명 점유자 × 감지 없는 관찰자', INVIS, NONE, true],
    ['투명 점유자 × 감지 관찰자', INVIS, DETECT, false],
    ['보통 점유자 × 감지 없는 관찰자', NONE, NONE, false],
    ['보통 점유자 × 감지 관찰자', NONE, DETECT, false],
  ])('%s → %s', (_label, occupant, observer, expected) => {
    expect(isHiddenFrom(occupant, observer, 'occ', 'obs')).toBe(expected)
  })

  it('은신 점유자는 감지 관찰자에게도 숨는다', () => {
    expect(isHiddenFrom(HIDDEN, NONE, 'occ', 'obs')).toBe(true)
    expect(isHiddenFrom(HIDDEN, DETECT, 'occ', 'obs')).toBe(true)
  })

  it('본인은 은신·투명이어도 자기에게 보인다', () => {
    const both = F_SET(HIDDEN, PINVIS)
    expect(isHiddenFrom(both, both, 'me', 'me')).toBe(false)
  })

  it('DM 투명(PDMINV)은 무시한다', () => {
    expect(isHiddenFrom(DM_INVIS, NONE, 'occ', 'obs')).toBe(false)
  })
})

describe('detectsInvisible', () => {
  it('관찰자 PDINVI면 true, 아니면 false다', () => {
    expect(detectsInvisible(DETECT)).toBe(true)
    expect(detectsInvisible(NONE)).toBe(false)
    expect(detectsInvisible(INVIS)).toBe(false)
  })
})
