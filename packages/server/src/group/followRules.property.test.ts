import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { CARETAKER, DM } from '../combat/constants.js'
import { planGroupSay, type GroupSayInput, type GroupSayPerson } from './followRules.js'

/** 그룹말 수신자 성질(follow-group-commands 스펙 §3.12) — 임의 그룹·화자·듣기 거부·PDMINV 조합. */

// 이름을 id로 두어 거부자(name)와 수신자(id)를 같은 집합에서 비교한다.
const personArb = (id: string): fc.Arbitrary<GroupSayPerson> =>
  fc.record({
    id: fc.constant(id),
    name: fc.constant(id),
    noTells: fc.boolean(),
    dmInvisible: fc.boolean(),
  })

/** 화자는 대장이거나 그룹원 가운데 하나다. */
const inputArb = (classArb: fc.Arbitrary<number>): fc.Arbitrary<GroupSayInput> =>
  fc.integer({ min: 1, max: 6 }).chain((size) => {
    const memberIds = Array.from({ length: size }, (_, i) => `m${i}`)
    return fc.record({
      group: fc.constant({ leaderId: 'lead', memberIds }),
      sender: fc.record({ id: fc.constantFrom('lead', ...memberIds), class: classArb }),
      text: fc.constant('안녕'),
      silenced: fc.constant(false),
      members: fc.tuple(...memberIds.map(personArb)),
      leader: personArb('lead'),
    })
  })

const anyClass = fc.integer({ min: 1, max: DM })

/** 전달 계획이면 돌려준다. 거부는 그룹원이 모두 PDMINV일 때뿐이어야 한다. */
function deliverPlan(input: GroupSayInput) {
  const plan = planGroupSay(input)
  if (plan.kind === 'deliver') {
    expect(input.members.some((m) => !m.dmInvisible)).toBe(true)
    return plan
  }
  expect(plan.kind).toBe('none')
  expect(input.members.every((m) => m.dmInvisible)).toBe(true)
  return undefined
}

describe('planGroupSay 수신자', () => {
  it('수신자와 거부자는 서로소이고 합치면 그룹 전체다(PDMINV는 거부자가 되지 않는다)', () => {
    fc.assert(
      fc.property(inputArb(anyClass), (input) => {
        const plan = deliverPlan(input)
        if (plan === undefined) return
        const people = [...input.members, input.leader]
        const refused = plan.refusals.map((r) => r.name)
        // 정렬한 이어 붙이기가 그룹과 같으면 빠짐·겹침·중복이 모두 없다.
        expect([...plan.recipients, ...refused].sort()).toEqual(people.map((p) => p.id).sort())
        const dmInvisible = people.filter((p) => p.dmInvisible).map((p) => p.id)
        expect(refused.filter((id) => dmInvisible.includes(id))).toEqual([])
      }),
    )
  })

  it('일반 화자면 듣기 거부한 다른 사람은 PDMINV가 아닌 한 모두 거부자다', () => {
    fc.assert(
      fc.property(inputArb(fc.integer({ min: 1, max: CARETAKER - 1 })), (input) => {
        const plan = deliverPlan(input)
        if (plan === undefined) return
        const expected = [...input.members, input.leader]
          .filter((p) => p.noTells && !p.dmInvisible && p.id !== input.sender.id)
          .map((p) => ({ name: p.name, leader: p.id === 'lead' }))
        expect(plan.refusals).toEqual(expected)
      }),
    )
  })

  it('화자는 늘 수신자다', () => {
    fc.assert(
      fc.property(inputArb(anyClass), (input) => {
        const plan = deliverPlan(input)
        if (plan !== undefined) expect(plan.recipients).toContain(input.sender.id)
      }),
    )
  })

  it('운영진(class 10 이상) 화자면 거부자가 없다', () => {
    fc.assert(
      fc.property(inputArb(fc.integer({ min: CARETAKER, max: DM })), (input) => {
        const plan = deliverPlan(input)
        if (plan !== undefined) expect(plan.refusals).toEqual([])
      }),
    )
  })
})
