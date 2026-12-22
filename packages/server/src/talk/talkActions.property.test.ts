import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import { maxWeight, type CarrierState } from 'shared'
import { ORENCH } from '../items/flags.js'
import { makeObjectTemplate } from '../items/objectFixtures.testutil.js'
import type { ObjectTemplate } from '../items/objectTemplate.js'
import { F_ISSET, OWTLES } from '../world/hexFlags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { judgeGive, type GiveOutcome } from './talkActions.js'

/** 주기 판정 property(monster-keyword-talk §3.11) — 원본 순서의 첫 실패 갈래와 같고 입력을 바꾸지 않는다. */

const templateArb: Arbitrary<ObjectTemplate> = fc
  .record({
    objnum: fc.integer({ min: 1, max: 900 }),
    keys: fc.array(fc.string({ maxLength: 4 }), { maxLength: 3 }),
    weight: fc.integer({ min: 0, max: 200 }),
    adjustment: fc.integer({ min: -3, max: 3 }),
    pdice: fc.integer({ min: 0, max: 10 }),
    questnum: fc.integer({ min: -1, max: 2 }),
    flags: fc.subarray([ORENCH, OWTLES]).map((bits) => flagsHex(...bits)),
  })
  .map((overrides) => makeObjectTemplate(overrides))

const contextArb: Arbitrary<CarrierState['context']> = fc.record({
  effectiveDexterity: fc.constant(10),
  effectiveStrength: fc.integer({ min: 3, max: 35 }),
  equipArmor: fc.constant(0),
  protection: fc.boolean(),
  characterClass: fc.integer({ min: 1, max: 12 }),
  level: fc.integer({ min: 1, max: 127 }),
  weaponAdjustment: fc.constant(0),
  weaponProficiency: fc.constant(0),
})

/** 개수·무게를 상한 언저리로 몰아 통과·거부 경계가 자주 나오게 한다. */
const scenarioArb = fc
  .record({
    template: fc.option(templateArb, { nil: undefined, freq: 8 }),
    context: contextArb,
    invCount: fc.oneof(fc.integer({ min: 0, max: 149 }), fc.integer({ min: 149, max: 152 })),
    slack: fc.oneof(fc.integer({ min: -2, max: 2 }), fc.integer({ min: -50, max: 200 })),
    roll: fc.integer({ min: 1, max: 100 }),
    done: fc.subarray([1, 2]),
  })
  .map(({ template, context, invCount, slack, roll, done }) => {
    const weightCarried = Math.max(0, maxWeight(context) - (template?.weight ?? 0) - slack)
    return { template, carrier: { weightCarried, invCount, context }, roll, done }
  })

/** 원본 판정 순서의 직역(command8.c:977-1008). */
function referenceKind(
  template: ObjectTemplate | undefined,
  { weightCarried, invCount, context }: CarrierState,
  done: readonly number[],
): GiveOutcome['kind'] {
  if (template === undefined) return 'no-template'
  if (weightCarried + template.weight > maxWeight(context) || invCount > 150) return 'full'
  return template.questnum > 0 && done.includes(template.questnum) ? 'quest-item' : 'give'
}

describe('judgeGive — property', () => {
  it('첫 실패 갈래가 참조 구현과 같고, 입력 불변이며, ORENCH일 때만 한 번 굴린다', () => {
    fc.assert(
      fc.property(scenarioArb, ({ template, carrier, roll, done }) => {
        const before = structuredClone({ template, carrier })
        const calls: [number, number][] = []
        const rng = (min: number, max: number): number => {
          calls.push([min, max])
          return roll
        }

        const outcome = judgeGive({
          template,
          carrier,
          rng,
          isQuestDone: (questnum) => done.includes(questnum),
        })

        expect(outcome.kind).toBe(referenceKind(template, carrier, done))
        expect({ template, carrier }).toEqual(before)
        const rolls = template !== undefined && F_ISSET(template.flags, ORENCH)
        expect(calls).toEqual(rolls ? [[1, 100]] : [])
        if (outcome.kind === 'give') expect(outcome.item.keys).not.toBe(template?.keys)
      }),
    )
  })
})
