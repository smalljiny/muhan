import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import { F_CLR, MTRADE } from '../world/hexFlags.js'
import { flagsHex, makeCreature, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { ownedDocArb } from './itemArbitraries.testutil.js'
import { makeObjectTemplate, makeTemplateIndex } from './objectFixtures.testutil.js'
import type { ObjectTemplateIndex } from './objectTemplate.js'
import { ONAMED } from './renameRemember.js'
import { ARMOR } from './taxonomy.js'
import { findTradeSlot, judgeTrade } from './trade.js'

/**
 * 교환 순수 판정 property(스펙 §3.10 중 순수 판정 몫).
 *
 * - 빈칸·중복 없는 `carry`에서 `findTradeSlot`은 원본 알고리즘 직역과 같은 칸·같은 보상을 낸다.
 * - 판정은 입력을 바꾸지 않고, 보상 템플릿은 인덱스의 참조 그대로다.
 */

/** 이름·별칭을 좁은 집합에서 뽑아 일치·불일치가 모두 자주 나오게 한다. */
const nameArb = fc.constantFrom('산삼', '이빨', '증표')
const keysArb = fc.array(fc.constantFrom('가', '나'), { maxLength: 2 })

/** 템플릿 번호 1..8 중 일부만 있는 인덱스 — 빠진 번호는 `load_obj` 실패다. */
const templatesArb: Arbitrary<ObjectTemplateIndex> = fc
  .uniqueArray(
    fc.record({
      objnum: fc.integer({ min: 1, max: 8 }),
      name: nameArb,
      keys: keysArb,
      questnum: fc.integer({ min: -1, max: 2 }),
    }),
    { selector: (t) => t.objnum, minLength: 3, maxLength: 8 },
  )
  .map((list) => makeTemplateIndex(list.map((t) => makeObjectTemplate(t))))

/** 원하는 칸이 0번부터 이어지고 중복이 없는 `carry[10]`. */
const denseCarryArb: Arbitrary<number[]> = fc
  .tuple(
    fc.uniqueArray(fc.integer({ min: 1, max: 8 }), { maxLength: 5 }),
    fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 5, maxLength: 5 }),
  )
  .map(([wanted, rewards]) => [...wanted, ...Array<number>(5 - wanted.length).fill(0), ...rewards])

/** 빈칸·중복·음수·짧은 길이를 모두 허용하는 `carry`. */
const anyCarryArb = fc.option(fc.array(fc.integer({ min: -2, max: 9 }), { maxLength: 10 }), {
  nil: undefined,
})

/** 템플릿과 같은 종류의 아이템 — 종류가 같으면 포트의 일치 조건은 원본과 같다. */
const offeredArb = fc
  .tuple(ownedDocArb, nameArb, keysArb)
  .map(([doc, name, keys]) => ({ ...doc, name, keys, type: ARMOR }))

/** 거의 모든 입력 — 앞쪽 거부 갈래에 몰린다. */
const anyScenarioArb = fc.record({
  carry: anyCarryArb,
  trades: fc.boolean(),
  object: offeredArb,
  templates: templatesArb,
})

/** 한 템플릿과 일치하는 멀쩡한 아이템을 교역 몬스터에게 내는 입력 — 짝 칸 갈래(보상·임무·없음)에 닿는다. */
const matchingScenarioArb = fc
  .tuple(
    templatesArb,
    ownedDocArb,
    fc.nat(),
    fc.integer({ min: 0, max: 4 }),
    fc.integer({ min: 0, max: 9 }),
  )
  .map(([templates, doc, pick, slot, rewardObjnum]) => {
    const list = [...templates.values()]
    const wanted = list[pick % list.length]
    if (wanted === undefined) throw new Error('템플릿이 비었다')
    const object = {
      ...doc,
      name: wanted.name,
      keys: [...wanted.keys],
      type: wanted.type,
      flags: F_CLR(doc.flags, ONAMED),
      shotscur: 100,
      shotsmax: 100,
    }
    const carry = Array<number>(10).fill(0)
    carry[slot] = wanted.objnum
    carry[slot + 5] = rewardObjnum
    return { carry, trades: true, object, templates }
  })

/**
 * 원본 목록 구성·탐색의 직역(command10.c:714-741). 쓰기 색인 `i`, 읽기 색인 `0..maxitem-1`을 그대로 둔다.
 * 일치하면 압축 색인(`found - 1`)과 그 짝 번호, 없으면 undefined.
 */
function referenceMatch(
  carry: readonly number[],
  object: { readonly name: string; readonly keys: readonly string[] },
  templates: ObjectTemplateIndex,
): { readonly slot: number; readonly rewardObjnum: number | undefined } | undefined {
  const objList: [number, number][] = []
  let maxitem = 0
  for (let i = 0; i < 5; i += 1) {
    const wanted = carry[i] ?? 0
    if (wanted <= 0) continue
    let found = false
    for (let j = 0; j < maxitem; j += 1) if (objList[j]?.[0] === wanted) found = true
    if (!found) {
      maxitem += 1
      objList[i] = [wanted, carry[i + 5] ?? 0]
    }
  }
  for (let i = 0; i < maxitem; i += 1) {
    const template = templates.get(objList[i]?.[0] ?? 0)
    if (template === undefined) continue
    if ((object.keys[0] ?? '') === (template.keys[0] ?? '') && object.name === template.name) {
      return { slot: i, rewardObjnum: objList[i]?.[1] }
    }
  }
  return undefined
}

describe('findTradeSlot — 원본 직역과 비교', () => {
  it('빈칸·중복 없는 carry에서 같은 칸과 같은 보상 번호를 낸다', () => {
    fc.assert(
      fc.property(denseCarryArb, offeredArb, templatesArb, (carry, object, templates) => {
        const slot = findTradeSlot(carry, object, templates)
        const reference = referenceMatch(carry, object, templates)
        expect(slot).toBe(reference?.slot)
        if (slot !== undefined) expect(carry[slot + 5]).toBe(reference?.rewardObjnum)
      }),
    )
  })
})

describe('judgeTrade — 입력 불변', () => {
  it('임의 입력에서 입력을 바꾸지 않고 보상은 인덱스 참조 그대로다', () => {
    fc.assert(
      fc.property(
        fc.oneof(anyScenarioArb, matchingScenarioArb),
        ({ carry, trades, object, templates }) => {
          const creature = makeCreature('mon-1', '허준', {
            flags: trades ? flagsHex(MTRADE) : NO_FLAGS,
            ...(carry === undefined ? {} : { carry }),
          })
          const before = structuredClone({ creature, object, templates })
          const refs = [creature.carry, object.keys, object.contains, ...templates.values()]

          const outcome = judgeTrade({ creature, object, templates, isQuestDone: () => false })

          expect({ creature, object, templates }).toEqual(before)
          const after = [creature.carry, object.keys, object.contains, ...templates.values()]
          expect(after.length).toBe(refs.length)
          after.forEach((ref, index) => expect(ref).toBe(refs[index]))
          if (outcome.kind === 'reward') {
            expect(outcome.template).toBe(templates.get(outcome.template.objnum))
          }
        },
      ),
    )
  })
})
