import { describe, it, expect } from 'vitest'
import { FIGHTER } from '../combat/constants.js'
import { HUMAN, MALE } from '../items/flags.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { loadObjectTemplates } from '../items/objectTemplate.js'
import { holdGate, readyGate, wearGate, type WearActor } from '../items/wear.js'
import { toInventoryItemView } from './inventoryView.js'

/**
 * 착용 동사 실데이터 가드 — `data/world/objects.json`(읽기만)의 모든 템플릿을 소지품 항목으로 바꿔, 실린 동사의
 * 명령이 빈 칸에서 "그럴 수 없는 물건"으로 거부하지 않는지 본다. 직업이나 레벨처럼 사람에 따라 다른 거부는 보지 않는다.
 */

/** 기준 액터 — 사람에 따라 다른 거부는 견주지 않으므로 값은 결과에 영향이 없다. */
const ACTOR: WearActor = {
  class: FIGHTER,
  level: 1,
  gender: MALE,
  alignment: 0,
  race: HUMAN,
  married: false,
}

const items = [...loadObjectTemplates().values()].map((template) => {
  const instance = makeObjectInstance({ ...template, keys: [...template.keys] })
  return {
    objnum: template.objnum,
    equipVerb: toInventoryItemView(instance).equipVerb,
    params: { ...instance, instance, occupiedSlots: new Set<number>(), actor: ACTOR },
  }
})

type Item = (typeof items)[number]

/** 동사가 실린 물건 가운데 그 명령의 게이트가 `code`로 거부하는 것의 번호. */
function mismatched(
  verb: NonNullable<Item['equipVerb']>,
  gate: (params: Item['params']) => object,
  code: string,
): number[] {
  return items
    .filter((item) => item.equipVerb === verb)
    .filter(({ params }) => {
      const outcome = gate(params)
      return 'code' in outcome && outcome.code === code
    })
    .map(({ objnum }) => objnum)
}

describe('toInventoryItemView equipVerb — 실데이터', () => {
  it('템플릿이 충분히 있고 세 동사가 저마다 하나 이상 나온다', () => {
    expect(items.length).toBeGreaterThan(600)
    const verbs = new Set(items.map(({ equipVerb }) => equipVerb))
    expect([...verbs]).toEqual(expect.arrayContaining(['wear', 'wield', 'hold']))
  })

  it('hold인 물건을 쥐기 판정이 not-holdable로 거부하지 않는다', () => {
    expect(mismatched('hold', holdGate, 'not-holdable')).toEqual([])
  })

  it('wear인 물건을 입기 판정이 not-wearable로 거부하지 않는다', () => {
    expect(mismatched('wear', wearGate, 'not-wearable')).toEqual([])
  })

  it('wield인 물건을 무장 판정이 not-wieldable로 거부하지 않는다', () => {
    const gate = (params: Item['params']) => readyGate({ ...params, isBoundOwner: true })
    expect(mismatched('wield', gate, 'not-wieldable')).toEqual([])
  })
})
