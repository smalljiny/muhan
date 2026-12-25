import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { fallResistance, isClimbRollRequired, resolveClimb } from './climb.js'
import { OCLIMB, PLEVIT } from './hexFlags.js'
import { XCLIMB, XDCLIM, XREPEL } from './moveGates.js'
import { exitFlags, flagsHex, makeExit, NO_FLAGS } from './roomFixtures.testutil.js'
import { createScriptedMrand } from './scriptedMrand.testutil.js'

/**
 * 등반 낙상 순수 판정 — 원본 command2.c:443-465(`move()` 등반 단계)·player.c:1270-1281(`fall_ply`).
 * dex 10은 bonus 0, dex 17은 bonus 2(+10), dex 0은 bonus -4(−20)다(player.c `bonus[]`).
 */

const climbExit = (...bits: number[]) => makeExit('위', exitFlags(...bits))

describe('XREPEL·OCLIMB 상수', () => {
  it('mtype.h 값과 같다(XREPEL 9, OCLIMB 16)', () => {
    expect([XREPEL, OCLIMB]).toEqual([9, 16])
  })
})

describe('isClimbRollRequired', () => {
  it.each([
    ['XCLIMB', [XCLIMB], true],
    ['XREPEL', [XREPEL], true],
    ['XCLIMB+XDCLIM', [XCLIMB, XDCLIM], true],
    ['XDCLIM 단독', [XDCLIM], false],
    ['플래그 없음', [], false],
  ])('%s 출구 → %s', (_label, bits, expected) => {
    expect(isClimbRollRequired(climbExit(...bits), NO_FLAGS)).toBe(expected)
  })

  it('PLEVIT 이동자는 XCLIMB·XREPEL 출구에서도 굴리지 않는다', () => {
    const levitating = flagsHex(PLEVIT)
    expect(isClimbRollRequired(climbExit(XCLIMB), levitating)).toBe(false)
    expect(isClimbRollRequired(climbExit(XREPEL), levitating)).toBe(false)
  })
})

describe('fallResistance', () => {
  const gear = (equipped: boolean, flags: string, pdice: number) => ({ equipped, flags, pdice })

  it('dex 보너스 × 5를 기본값으로 한다', () => {
    expect(fallResistance(10, [])).toBe(0)
    expect(fallResistance(17, [])).toBe(10)
    expect(fallResistance(0, [])).toBe(-20)
  })

  it('착용한 OCLIMB 아이템의 pdice × 3만 더한다', () => {
    const inventory = [
      gear(true, flagsHex(OCLIMB), 4),
      gear(true, flagsHex(OCLIMB), 1),
      gear(false, flagsHex(OCLIMB), 7),
      gear(true, NO_FLAGS, 9),
    ]
    expect(fallResistance(17, inventory)).toBe(10 + 4 * 3 + 1 * 3)
  })
})

describe('resolveClimb', () => {
  const input = (bits: number[], resistance = 0, hpCurrent = 100, flags = NO_FLAGS) => ({
    exit: climbExit(...bits),
    flags,
    hpCurrent,
    fallResistance: resistance,
  })

  it('발동하지 않는 출구는 rng를 부르지 않고 none', () => {
    const { rng, consumed } = createScriptedMrand([])
    expect(resolveClimb(input([XDCLIM]), rng)).toEqual({ kind: 'none' })
    expect(resolveClimb(input([XCLIMB], 0, 100, flagsHex(PLEVIT)), rng)).toEqual({ kind: 'none' })
    expect(consumed()).toEqual([])
  })

  it('굴림이 fall 이상이면 rng(1,100) 1회만 부르고 none', () => {
    // fall = 50 − 0 = 50, rng = fall → 무사(strict <)
    const { rng, consumed } = createScriptedMrand([50])
    expect(resolveClimb(input([XCLIMB]), rng)).toEqual({ kind: 'none' })
    expect(consumed()).toEqual([[1, 100, 50]])
  })

  it('굴림이 fall − 1이면 낙상하고 피해 굴림 rng(5, 15 + trunc(fall/10))을 부른다', () => {
    // fall = 50 − 3 = 47 → 피해 상한 15 + 4 = 19
    const { rng, consumed } = createScriptedMrand([46, 7])
    expect(resolveClimb(input([XCLIMB], 3), rng)).toMatchObject({ kind: 'hurt', damage: 7 })
    expect(consumed()).toEqual([
      [1, 100, 46],
      [5, 19, 7],
    ])
  })

  it('XDCLIM이 있으면 fall에 50을 더한다', () => {
    // fall = 50 + 50 − 0 = 100 → 굴림 99 낙상, 피해 상한 25
    const { rng, consumed } = createScriptedMrand([99, 5])
    resolveClimb(input([XCLIMB, XDCLIM]), rng)
    expect(consumed()).toEqual([
      [1, 100, 99],
      [5, 25, 5],
    ])
  })

  it('fall ≤ 1이어도 굴리며 낙상하지 않는다', () => {
    const { rng, consumed } = createScriptedMrand([1])
    expect(resolveClimb(input([XREPEL], 60), rng)).toEqual({ kind: 'none' })
    expect(consumed()).toEqual([[1, 100, 1]])
  })

  it('hpCurrent = damage면 사망, damage + 1이면 부상', () => {
    expect(resolveClimb(input([XCLIMB], 0, 9), createScriptedMrand([1, 9]).rng)).toEqual({
      kind: 'died',
    })
    expect(resolveClimb(input([XCLIMB], 0, 10), createScriptedMrand([1, 9]).rng)).toMatchObject({
      kind: 'hurt',
      damage: 9,
    })
  })

  it.each([
    ['XCLIMB', [XCLIMB], true],
    ['XREPEL만', [XREPEL], false],
    ['XCLIMB+XREPEL', [XCLIMB, XREPEL], true],
    ['XREPEL+XDCLIM', [XREPEL, XDCLIM], false],
  ])('halts: %s → %s', (_label, bits, halts) => {
    expect(resolveClimb(input(bits), createScriptedMrand([1, 5]).rng)).toEqual({
      kind: 'hurt',
      damage: 5,
      halts,
    })
  })

  it('낙상 피해 굴림은 항상 rng(5, 15 + trunc(fall/10))이다(property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: -100, max: 48 }), fc.boolean(), (resistance, difficult) => {
        const bits = difficult ? [XCLIMB, XDCLIM] : [XCLIMB]
        const fall = (difficult ? 50 : 0) + 50 - resistance
        const { rng, consumed } = createScriptedMrand([1, 5])
        resolveClimb(input(bits, resistance, 1000), rng)
        expect(consumed()[1]).toEqual([5, 15 + Math.trunc(fall / 10), 5])
      }),
    )
  })
})
