import { describe, expect, it } from 'vitest'
import type { ExitEdge } from 'shared'
import { isFleeClimbBlocked } from './flee.js'
import { PFLYSP, PLEVIT } from './hexFlags.js'
import {
  isFemaleOnlyBlocked,
  isFlightBlocked,
  isMaleOnlyBlocked,
  isNakedBlocked,
  XCLIMB,
  XDCLIM,
  XFEMAL,
  XFLYSP,
  XMALES,
  XNAKED,
} from './moveGates.js'
import { exitFlags, flagsHex, NO_FLAGS } from './roomFixtures.testutil.js'

// 지정 비트만 세팅한 출구를 만든다.
function exitWith(...bits: number[]): ExitEdge {
  return { name: '북', targetRoomId: 2, flags: exitFlags(...bits), key: 0, ltime: 0, interval: 60 }
}

describe('isNakedBlocked', () => {
  it('XNAKED 출구에서 소지 무게 1이면 막고 0이면 통과한다', () => {
    expect(isNakedBlocked(exitWith(XNAKED), 1)).toBe(true)
    expect(isNakedBlocked(exitWith(XNAKED), 0)).toBe(false)
  })
  it('XNAKED 없는 출구는 무게와 무관하게 통과한다', () => {
    expect(isNakedBlocked(exitWith(), 100)).toBe(false)
  })
})

describe('isFemaleOnlyBlocked', () => {
  it('XFEMAL 출구에서 남성(1)만 막는다', () => {
    expect(isFemaleOnlyBlocked(exitWith(XFEMAL), 1)).toBe(true)
    expect(isFemaleOnlyBlocked(exitWith(XFEMAL), 2)).toBe(false)
  })
  it('gender 미설정은 남성이 아니라 통과한다', () => {
    expect(isFemaleOnlyBlocked(exitWith(XFEMAL), undefined)).toBe(false)
  })
  it('XFEMAL 없는 출구는 통과한다', () => {
    expect(isFemaleOnlyBlocked(exitWith(), 1)).toBe(false)
  })
})

describe('isMaleOnlyBlocked', () => {
  it('XMALES 출구에서 남성이 아니면(2) 막고 남성(1)은 통과한다', () => {
    expect(isMaleOnlyBlocked(exitWith(XMALES), 2)).toBe(true)
    expect(isMaleOnlyBlocked(exitWith(XMALES), 1)).toBe(false)
  })
  it('gender 미설정은 남성이 아니라 막는다', () => {
    expect(isMaleOnlyBlocked(exitWith(XMALES), undefined)).toBe(true)
  })
  it('XMALES 없는 출구는 통과한다', () => {
    expect(isMaleOnlyBlocked(exitWith(), 2)).toBe(false)
  })
})

describe('isFlightBlocked', () => {
  it('XFLYSP 출구에서 PFLYSP 없으면 막고 있으면 통과한다', () => {
    expect(isFlightBlocked(exitWith(XFLYSP), NO_FLAGS)).toBe(true)
    expect(isFlightBlocked(exitWith(XFLYSP), flagsHex(PFLYSP))).toBe(false)
  })
  it('XFLYSP 없는 출구는 통과한다', () => {
    expect(isFlightBlocked(exitWith(), NO_FLAGS)).toBe(false)
  })
})

describe('isFleeClimbBlocked', () => {
  it('XCLIMB·XDCLIM은 각각 단독으로 PLEVIT 없으면 막는다', () => {
    expect(isFleeClimbBlocked(exitWith(XCLIMB), NO_FLAGS)).toBe(true)
    expect(isFleeClimbBlocked(exitWith(XDCLIM), NO_FLAGS)).toBe(true)
  })
  it('PLEVIT가 있으면 통과한다', () => {
    expect(isFleeClimbBlocked(exitWith(XCLIMB), flagsHex(PLEVIT))).toBe(false)
    expect(isFleeClimbBlocked(exitWith(XDCLIM), flagsHex(PLEVIT))).toBe(false)
  })
  it('등반 플래그 없는 출구는 통과한다', () => {
    expect(isFleeClimbBlocked(exitWith(), NO_FLAGS)).toBe(false)
  })
})
