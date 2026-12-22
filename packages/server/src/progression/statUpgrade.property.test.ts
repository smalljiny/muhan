import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  characterSchema,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
} from 'shared'
import { CARETAKER } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { applyStatUpgrade, judgeStatUpgrade } from './statUpgrade.js'

/**
 * 향상 체력·도력 구입 property(스펙 §3.10) — 임의 units(1~3000)·굴림열에서 증가량 범위, 비용, 바뀌는 키,
 * 입력 불변을 고정한다.
 */

const NOW = 7000
const FLOOR = 100_000_000
const UNIT = 1_000_000

const inputArb = fc.integer({ min: 1, max: 3000 }).chain((units) =>
  fc.record({
    units: fc.constant(units),
    rolls: fc.array(fc.integer({ min: 0, max: 3 }), { minLength: units, maxLength: units }),
    remainder: fc.integer({ min: 0, max: UNIT - 1 }),
    spareGold: fc.integer({ min: 0, max: 1_000_000_000 }),
    bonus: fc.option(fc.integer({ min: 0, max: 1099 }), { nil: undefined }),
    vital: fc.constantFrom<'hp' | 'mp'>('hp', 'mp'),
    upDmgActive: fc.boolean(),
  }),
)

describe('applyStatUpgrade property — 체력·도력', () => {
  it('증가량 ∈ [3·units−1, 6·units−1], 1억 초과분을 전부 쓰고 네 키만 바꾼다', () => {
    fc.assert(
      fc.property(inputArb, ({ units, rolls, remainder, spareGold, bonus, vital, upDmgActive }) => {
        const bonusKey = vital === 'hp' ? 'hpMaxBonus' : 'mpMaxBonus'
        const currentKey = vital === 'hp' ? 'hpCurrent' : 'mpCurrent'
        const char = makeCharacter({
          class: CARETAKER,
          level: 127,
          experience: FLOOR + units * UNIT + remainder,
          gold: units * UNIT + spareGold,
          upDmg: { until: upDmgActive ? NOW : null, readyAt: NOW },
          ...(bonus === undefined ? {} : { [bonusKey]: bonus }),
        })
        const before = structuredClone(char)

        const verdict = judgeStatUpgrade(char, vital, NOW)
        expect(verdict).toEqual({ ok: true, kind: 'vital', vital, units })
        if (!verdict.ok) return
        let rolled = 0
        const next = applyStatUpgrade(char, verdict, () => rolls[rolled++] ?? 0, NOW)

        expect(rolled).toBe(units)
        const gain = (next[bonusKey] ?? 0) - (bonus ?? 0)
        expect(gain).toBe(3 * units - 1 + rolls.reduce((a, b) => a + b, 0))
        expect(gain).toBeGreaterThanOrEqual(3 * units - 1)
        expect(gain).toBeLessThanOrEqual(6 * units - 1)
        expect(next.experience).toBeGreaterThanOrEqual(FLOOR)
        expect(next.experience).toBeLessThan(FLOOR + UNIT)
        expect(next.gold).toBe(before.gold - units * UNIT)
        const max = vital === 'hp' ? resolveEffectiveHpMax : resolveEffectiveMpMax
        expect(next[currentKey]).toBe(max(next, NOW))

        const changed = new Set<string>(['experience', 'gold', bonusKey, currentKey])
        const keys = new Set([...Object.keys(char), ...Object.keys(next)]) as Set<keyof Character>
        for (const key of keys) {
          if (!changed.has(key)) expect(next[key]).toBe(char[key])
        }
        expect(char).toEqual(before)
        expect(characterSchema.safeParse(next).success).toBe(true)
      }),
      { numRuns: 200 },
    )
  })
})
