import { describe, it, expect } from 'vitest'
import { maxWeight, type CarrierState, type ItemInstance } from 'shared'
import { makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { carryState } from './carryState.js'
import { MONEY } from './taxonomy.js'
import { planGetAll, type GetAllOutcome } from './all.js'

/**
 * `모두` 줍기의 임무 물건 판정(quest-completion-rewards 스펙 §3.4, D8) — 오라클 `command2.c:958-980`. 완료한 임무
 * 물건은 무거운 물건처럼 세고, 같은 회차에 고른 번호도 완료로 본다.
 */

const CARRIER: CarrierState = carryState({ character: makeCharacter(), inventory: [] }, NO_FLAGS)
const TOO_HEAVY = maxWeight(CARRIER.context) + 1

function questItem(
  id: string,
  questnum: number,
  overrides: Partial<ItemInstance> = {},
): ItemInstance {
  return makeItem(id, '편지', NO_FLAGS, [], { type: 5, weight: 1, questnum, ...overrides })
}

function plan(items: ItemInstance[], completed: readonly number[] = []): GetAllOutcome {
  return planGetAll({
    room: makeRoom({ items }),
    observerFlags: NO_FLAGS,
    observerClass: 0,
    gold: 0,
    carrier: CARRIER,
    isQuestDone: (questnum) => completed.includes(questnum),
  })
}

describe('planGetAll — 임무 물건', () => {
  it('같은 번호가 둘이면 첫째만 줍고 둘째는 무거움으로 센다', () => {
    const first = questItem('i-1', 11)

    expect(plan([first, questItem('i-2', 11)])).toEqual({
      kind: 'taken',
      taken: [first],
      gold: 0,
      tooHeavy: true,
    })
  })

  it('다른 번호 둘은 모두 줍는다', () => {
    const items = [questItem('i-1', 11), questItem('i-2', 12)]

    expect(plan(items)).toEqual({ kind: 'taken', taken: items, gold: 0, tooHeavy: false })
  })

  it('일반 물건(번호 0) 둘은 누적에 걸리지 않는다', () => {
    const items = [questItem('i-1', 0), questItem('i-2', 0)]

    expect(plan(items)).toEqual({ kind: 'taken', taken: items, gold: 0, tooHeavy: false })
  })

  it('완료한 물건만 있으면 all-failed다', () => {
    expect(plan([questItem('i-1', 11)], [11])).toEqual({ kind: 'all-failed' })
  })

  it('무게로 못 주운 물건의 번호는 누적하지 않는다', () => {
    const light = questItem('i-2', 11)

    expect(plan([questItem('i-1', 11, { weight: TOO_HEAVY }), light])).toMatchObject({
      kind: 'taken',
      taken: [light],
      tooHeavy: true,
    })
  })

  it('임무 금화 둘 — 같은 번호면 첫째만, 다른 번호면 둘 다 더한다', () => {
    const coin = (id: string, questnum: number, value: number) =>
      questItem(id, questnum, { type: MONEY, value })
    const [first, same, other] = [coin('c-1', 10, 30), coin('c-2', 10, 40), coin('c-3', 12, 50)]

    expect(plan([first, same])).toEqual({
      kind: 'taken',
      taken: [first],
      gold: 30,
      tooHeavy: true,
    })
    expect(plan([first, other])).toEqual({
      kind: 'taken',
      taken: [first, other],
      gold: 80,
      tooHeavy: false,
    })
  })

  it('입력(바닥 배열·원소·완료 목록)을 바꾸지 않는다', () => {
    const items = [questItem('i-1', 11), questItem('i-2', 11)]
    const completed: readonly number[] = Object.freeze([3])
    const before = structuredClone(items)

    plan(items, completed)

    expect(items).toEqual(before)
    expect(completed).toEqual([3])
  })
})
