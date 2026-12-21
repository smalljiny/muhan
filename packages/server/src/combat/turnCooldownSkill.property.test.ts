import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { CombatRng } from './dice.js'
import {
  TURN_COOLDOWN_SKILLS,
  resolveTurnCooldownSkill,
  turnCooldownChance,
  type TurnCooldownAttacker,
  type TurnCooldownOutcome,
  type TurnCooldownSkill,
  type TurnCooldownTarget,
} from './turnCooldownSkill.js'

/**
 * resolveTurnCooldownSkill 불변식 — 임의 기술·클래스·레벨·능력치·대상 hp/hpmax/MUNDED·rng 값(스펙 §3.8).
 */

const RANGER = 7

/** 기술별 허용 결과 갈래 — 기대값 리터럴. */
const ALLOWED: Readonly<Record<TurnCooldownSkill, readonly TurnCooldownOutcome[]>> = {
  magic_stop: ['resisted', 'applied', 'damaged'],
  poison_mon: ['resisted', 'applied', 'damaged'],
  turn: ['resisted', 'damaged', 'destroyed'],
  absorb: ['resisted', 'damaged', 'backlash'],
}

const skillArb = fc.constantFrom(...TURN_COOLDOWN_SKILLS)

const attackerArb: fc.Arbitrary<TurnCooldownAttacker> = fc.record({
  level: fc.integer({ min: 1, max: 127 }),
  class: fc.integer({ min: 0, max: 12 }),
  dexterity: fc.integer({ min: 0, max: 80 }),
  piety: fc.integer({ min: 0, max: 80 }),
  effectiveIntelligence: fc.integer({ min: 0, max: 80 }),
})

const targetArb: fc.Arbitrary<TurnCooldownTarget> = fc.record({
  level: fc.integer({ min: 0, max: 127 }),
  hpCurrent: fc.integer({ min: -10, max: 5000 }),
  hpMax: fc.integer({ min: 1, max: 5000 }),
  undead: fc.boolean(),
})

/** 굴림 값 열 — `[min, max]` 안으로 접어 돌려주는 rng를 만든다. */
const rollsArb = fc.array(fc.nat(), { minLength: 4, maxLength: 4 })

function foldedRng(values: readonly number[]): CombatRng {
  let i = 0
  return (min, max) => {
    const v = values[i % values.length] ?? 0
    i += 1
    return min + (v % (max - min + 1))
  }
}

const caseArb = fc.record({
  skill: skillArb,
  attacker: attackerArb,
  target: targetArb,
  rolls: rollsArb,
})

describe('resolveTurnCooldownSkill — property', () => {
  it('성공률은 80 이하다(혈도봉쇄·포졸은 command7.c:1257 +10으로 90 이하)', () => {
    fc.assert(
      fc.property(
        skillArb,
        attackerArb,
        fc.integer({ min: 0, max: 127 }),
        (skill, attacker, targetLevel) => {
          const cap = skill === 'magic_stop' && attacker.class === RANGER ? 90 : 80
          expect(turnCooldownChance(skill, attacker, targetLevel)).toBeLessThanOrEqual(cap)
        },
      ),
    )
  })

  it('원장은 [0, 차감 전 hpcur] 안이다', () => {
    fc.assert(
      fc.property(caseArb, ({ skill, attacker, target, rolls }) => {
        const r = resolveTurnCooldownSkill(foldedRng(rolls), { skill, attacker, target })
        if (r.damage === undefined) return
        expect(r.damage.ledger).toBeGreaterThanOrEqual(0)
        expect(r.damage.ledger).toBeLessThanOrEqual(target.hpCurrent)
      }),
    )
  })

  it('혈도봉쇄는 hp >= 1이면 처치하지 않는다(amount < hpcur)', () => {
    fc.assert(
      fc.property(caseArb, ({ attacker, target, rolls }) => {
        fc.pre(target.hpCurrent >= 1)
        const r = resolveTurnCooldownSkill(foldedRng(rolls), {
          skill: 'magic_stop',
          attacker,
          target,
        })
        expect(r.damage?.amount ?? 0).toBeLessThan(target.hpCurrent)
      }),
    )
  })

  it('방혼술 damaged면 amount >= 1이다', () => {
    fc.assert(
      fc.property(caseArb, ({ attacker, target, rolls }) => {
        const r = resolveTurnCooldownSkill(foldedRng(rolls), { skill: 'turn', attacker, target })
        if (r.outcome !== 'damaged') return
        expect(r.damage?.amount ?? 0).toBeGreaterThanOrEqual(1)
      }),
    )
  })

  it('outcome은 기술별 허용 집합 안이다', () => {
    fc.assert(
      fc.property(caseArb, ({ skill, attacker, target, rolls }) => {
        const r = resolveTurnCooldownSkill(foldedRng(rolls), { skill, attacker, target })
        expect(ALLOWED[skill]).toContain(r.outcome)
      }),
    )
  })

  it('amount > 0이면 damaged·destroyed이고, destroyed면 amount = ledger = hpcur다', () => {
    fc.assert(
      fc.property(caseArb, ({ skill, attacker, target, rolls }) => {
        const r = resolveTurnCooldownSkill(foldedRng(rolls), { skill, attacker, target })
        if ((r.damage?.amount ?? 0) > 0) expect(['damaged', 'destroyed']).toContain(r.outcome)
        if (r.outcome === 'destroyed') {
          expect(r.damage).toEqual({ amount: target.hpCurrent, ledger: target.hpCurrent })
        }
      }),
    )
  })
})
