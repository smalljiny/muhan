import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import { objectSchema, type ObjectInstance } from 'shared'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { FIGHTER } from '../combat/constants.js'
import { ARMOR, HELD, MAXWEAR } from './taxonomy.js'
import { HUMAN, MALE } from './flags.js'
import type { WearActor } from './wear.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { planRemoveAll, planWearAll } from './equip.js'

/**
 * `planWearAll` property(T-PR1·T-PR2) — 착용 가능 후보와 범위 밖 후보를 명시적으로 섞은 소지품에서 슬롯 불변식과
 * `planRemoveAll` 왕복을 본다. 두 후보는 wearflag 하나만 다르고 둘 다 저장 스키마(`objectSchema`)를 통과한다 —
 * property가 다루는 손상 필드는 wearflag 하나다.
 */

const ACTOR: WearActor = {
  class: FIGHTER,
  level: 1,
  gender: MALE,
  alignment: 0,
  race: HUMAN,
  married: false,
}

/** 착용 가능 wearflag — `1..19`에서 HELD(17)를 뺀 값(WIELD 20은 범위 끝이라 애초에 없다). */
const wearableFlag = fc.integer({ min: 1, max: 19 }).filter((flag) => flag !== HELD)
/** 범위 밖 wearflag — `[-1000, 0] ∪ [21, 1000]`. */
const outOfRangeFlag = fc.oneof(
  fc.integer({ min: -1000, max: 0 }),
  fc.integer({ min: MAXWEAR + 1, max: 1000 }),
)
/** 공통 필드 중 생성하는 것 — 내구도(1~1000). */
const shotsArb = fc.record({
  shotscur: fc.integer({ min: 1, max: 1000 }),
  shotsmax: fc.integer({ min: 1, max: 1000 }),
})

interface Spec {
  readonly wearflag: number
  readonly shotscur: number
  readonly shotsmax: number
}

const specArb = (flag: Arbitrary<number>): Arbitrary<Spec> =>
  fc.tuple(flag, shotsArb).map(([wearflag, shots]) => ({ wearflag, ...shots }))

/** 후보 문서 — 생성 순번으로 `_id`를 유일하게 하고 나머지 공통 필드는 고정한다. */
function toCandidate(spec: Spec, index: number): ObjectInstance {
  return makeObjectInstance({
    _id: `obj-${index}`,
    type: ARMOR,
    flags: NO_FLAGS,
    armor: 0,
    questnum: 0,
    equipped: false,
    slot: null,
    contains: [],
    ...spec,
  })
}

/** 착용 가능 후보·범위 밖 후보를 각각 1개 이상 넣고 섞은 소지품. */
const inventoryArb: Arbitrary<{
  readonly inventory: readonly ObjectInstance[]
  readonly outOfRangeIds: ReadonlySet<string>
}> = fc
  .tuple(
    fc.array(specArb(wearableFlag), { minLength: 1, maxLength: 12 }),
    fc.array(specArb(outOfRangeFlag), { minLength: 1, maxLength: 6 }),
  )
  .chain(([wearable, outOfRange]) => {
    const tagged = [
      ...wearable.map((spec) => ({ spec, outOfRange: false })),
      ...outOfRange.map((spec) => ({ spec, outOfRange: true })),
    ]
    return fc.shuffledSubarray(tagged, { minLength: tagged.length, maxLength: tagged.length })
  })
  .map((tagged) => {
    const inventory = tagged.map((entry, index) => toCandidate(entry.spec, index))
    const outOfRangeIds = new Set(
      inventory.filter((_, index) => tagged[index]?.outOfRange === true).map((doc) => doc._id),
    )
    return { inventory, outOfRangeIds }
  })

/** 계획 문서를 소지품의 같은 위치에 둔다(`applyEquipChange`와 같은 id 교체). */
function applyPlan(
  inventory: readonly ObjectInstance[],
  changed: readonly ObjectInstance[],
): readonly ObjectInstance[] {
  const byId = new Map(changed.map((doc) => [doc._id, doc]))
  return inventory.map((doc) => byId.get(doc._id) ?? doc)
}

function plan(inventory: readonly ObjectInstance[]) {
  return planWearAll({ inventory, observerFlags: NO_FLAGS, actor: ACTOR })
}

describe('planWearAll — property', () => {
  it('전제: 생성한 모든 후보가 저장 스키마를 통과한다', () => {
    fc.assert(
      fc.property(inventoryArb, ({ inventory }) => {
        for (const doc of inventory) expect(objectSchema.safeParse(doc).success).toBe(true)
      }),
    )
  })

  it('착용 슬롯이 겹치지 않고 [0, MAXWEAR) 안이며 범위 밖 후보는 입지 않고 첫 착용 가능 후보는 입는다', () => {
    fc.assert(
      fc.property(inventoryArb, ({ inventory, outOfRangeIds }) => {
        const result = plan(inventory)
        const slots = result.map((doc) => doc.slot)

        expect(new Set(slots).size).toBe(slots.length)
        for (const slot of slots) {
          expect(slot).not.toBeNull()
          expect(slot as number).toBeGreaterThanOrEqual(0)
          expect(slot as number).toBeLessThan(MAXWEAR)
        }
        for (const doc of result) expect(outOfRangeIds.has(doc._id)).toBe(false)
        const firstWearable = inventory.find((doc) => !outOfRangeIds.has(doc._id))
        expect(result.map((doc) => doc._id)).toContain(firstWearable?._id)
      }),
    )
  })

  it('착용 뒤 planRemoveAll을 적용하면 소지품이 모두 미착용으로 돌아오고 id·순서가 같다', () => {
    fc.assert(
      fc.property(inventoryArb, ({ inventory }) => {
        const worn = applyPlan(inventory, plan(inventory))
        const restored = applyPlan(worn, planRemoveAll(worn))

        expect(restored.map((doc) => doc._id)).toEqual(inventory.map((doc) => doc._id))
        for (const doc of restored) {
          expect(doc.equipped).toBe(false)
          expect(doc.slot).toBeNull()
        }
        expect(restored).toEqual(inventory)
      }),
    )
  })
})
