import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  circleChance,
  bashChance,
  kickChance,
  backstabDamage,
  bashDamage,
  kickDamage,
} from './meleeSkill.js'
import type { CombatRng } from './dice.js'
import { ZERO_FLAGS, flagsWith } from './combatTick.testutil.js'
import { F_SET } from '../world/hexFlags.js'

/**
 * 직업 전투 기술의 property — 원본 command7.c(기습)·command8.c(교란·맹공·차기) 대조.
 * 상한·배수의 기대값은 원문 리터럴이다(구현 상수 import 금지).
 * 사례 표는 meleeSkill.test.ts(자격·성공률·명중)와 meleeSkill.damage.test.ts(피해·간격)가 맡는다.
 * 클래스 번호: 1 자객 · 2 권법가(BARBARIAN) · 3 성직자 · 4 검사(FIGHTER) · 5 마법사 · 6 성기사 ·
 * 7 레인저 · 8 도둑 · 9 무적 · 10 운영진 · 11 부운영자 · 12 운영자.
 */

const ZERO = ZERO_FLAGS
const bit = (n: number): string => flagsWith(n)

/** 원본 범위 안의 값으로 접어 주는 rng — property에서 임의 정수 목록을 굴림으로 쓴다. 반환값을 기록한다. */
function foldRng(seeds: readonly number[]): { rng: CombatRng; returned: number[] } {
  const returned: number[] = []
  let i = 0
  const rng: CombatRng = (min, max) => {
    const seed = seeds[i % seeds.length] ?? 0
    i += 1
    const v = min + (seed % (max - min + 1))
    returned.push(v)
    return v
  }
  return { rng, returned }
}

describe('property', () => {
  const diceArb = fc.record({
    ndice: fc.integer({ min: 1, max: 4 }),
    sdice: fc.integer({ min: 1, max: 10 }),
    pdice: fc.integer({ min: 0, max: 6 }),
  })
  const seedsArb = fc.array(fc.nat({ max: 1000 }), { minLength: 1, maxLength: 12 })
  const sumFirst = (values: readonly number[], n: number, p: number): number =>
    values.slice(0, n).reduce((acc, v) => acc + v, p)

  it('기습: 도둑 피해 ∈ {2d, 3d}, 자객·≥무적 피해 = 5d', () => {
    fc.assert(
      fc.property(diceArb, fc.constantFrom(1, 8, 9, 10, 11, 12), seedsArb, (dice, cls, seeds) => {
        const { rng, returned } = foldRng(seeds)
        const damage = backstabDamage(rng, { dice, attackerClass: cls })
        const d = sumFirst(returned, dice.ndice, dice.pdice)
        if (cls === 8) expect([2 * d, 3 * d]).toContain(damage)
        else expect(damage).toBe(5 * d)
      }),
    )
  })

  it('맹공: 검사 피해 ≥ trunc(hp/4), 원장 ≤ hp, 무기 피해는 trunc(1.5d)의 보정 집합 안', () => {
    fc.assert(
      fc.property(
        diceArb,
        fc.constantFrom(2, 4, 9, 12),
        fc.integer({ min: 1, max: 5000 }),
        seedsArb,
        (dice, cls, hp, seeds) => {
          const { rng, returned } = foldRng(seeds)
          const { damage, ledgerAmount } = bashDamage(rng, {
            weapon: dice,
            selfDice: { ndice: 1, sdice: 1, pdice: 0 },
            attackerClass: cls,
            targetHp: hp,
          })
          const base = Math.trunc(1.5 * sumFirst(returned, dice.ndice, dice.pdice))
          expect(ledgerAmount).toBeLessThanOrEqual(hp)
          if (cls === 4) {
            expect(damage).toBeGreaterThanOrEqual(Math.trunc(hp / 4))
            expect([base, base * 3, Math.trunc(hp / 4)]).toContain(damage)
          } else if (cls === 2) {
            expect([base, Math.trunc(base * 1.5)]).toContain(damage)
          } else {
            expect(damage).toBe(base)
          }
        },
      ),
    )
  })

  it('차기: 피해 = 8d, [8(n+p), 8(n·s+p)] 안', () => {
    fc.assert(
      fc.property(diceArb, seedsArb, (dice, seeds) => {
        const { rng, returned } = foldRng(seeds)
        const damage = kickDamage(rng, dice)
        expect(damage).toBe(8 * sumFirst(returned, dice.ndice, dice.pdice))
        expect(damage).toBeGreaterThanOrEqual(8 * (dice.ndice + dice.pdice))
        expect(damage).toBeLessThanOrEqual(8 * (dice.ndice * dice.sdice + dice.pdice))
      }),
    )
  })

  const attackerArb = fc.record({
    level: fc.integer({ min: 1, max: 200 }),
    dexterity: fc.integer({ min: 0, max: 63 }),
    effectiveStrength: fc.integer({ min: 0, max: 63 }),
    class: fc.integer({ min: 1, max: 12 }),
    blind: fc.boolean(),
  })
  const targetArb = fc.record({
    kind: fc.constantFrom<'monster' | 'player'>('monster', 'player'),
    level: fc.integer({ min: 1, max: 200 }),
    dexterity: fc.integer({ min: 0, max: 63 }),
    flags: fc.constantFrom(ZERO, bit(14), bit(44), F_SET(bit(14), 44)),
  })

  it('세 성공률은 상한(교란 80·맹공 85·차기 85)을 넘지 않는다', () => {
    fc.assert(
      fc.property(attackerArb, targetArb, (a, t) => {
        expect(circleChance(a, t)).toBeLessThanOrEqual(80)
        expect(bashChance(a, t)).toBeLessThanOrEqual(85)
        expect(kickChance(a, t)).toBeLessThanOrEqual(85)
      }),
    )
  })

  it('MNOCIR 대상 또는 실명 공격자의 교란 성공률은 항상 1', () => {
    fc.assert(
      fc.property(attackerArb, targetArb, (a, t) => {
        expect(circleChance({ ...a, blind: true }, t)).toBe(1)
        expect(circleChance(a, { ...t, flags: F_SET(t.flags, 44) })).toBe(1)
      }),
    )
  })
})
