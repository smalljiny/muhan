import { describe, it, expect } from 'vitest'
import { maxWeight, type CarrierState, type ItemInstance } from 'shared'
import { makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { isQuestCompleted } from '../quest/quests.js'
import { carryState } from './carryState.js'
import { MONEY } from './taxonomy.js'
import { judgeFloorItem, resolveGet } from './get.js'

/**
 * 임무 물건 줍기 판정(quest-completion-rewards 스펙 §3.4) — 오라클 `command2.c:778-804`. 처음이면 줍고 이미
 * 완료했으면 `quest-done`이다. 판정 순서(7행 type → 8행 무게 → 9행 임무, 금화는 임무 → 금액)를 고정한다.
 */

const QUEST_NO = 5
const CARRIER: CarrierState = carryState({ character: makeCharacter(), inventory: [] }, NO_FLAGS)
const TOO_HEAVY = maxWeight(CARRIER.context) + 1

function letter(overrides: Partial<ItemInstance> = {}): ItemInstance {
  return makeItem('i-letter', '편지', NO_FLAGS, [], {
    type: 5,
    weight: 1,
    questnum: QUEST_NO,
    ...overrides,
  })
}

function questCoin(value: number): ItemInstance {
  return letter({ type: MONEY, value })
}

/** 완료한 번호 목록을 든 인물의 판정 함수. */
function doneOf(...completedQuests: number[]): (questnum: number) => boolean {
  const character = makeCharacter({ completedQuests })
  return (questnum) => isQuestCompleted(character, questnum)
}

describe('judgeFloorItem — 임무 물건', () => {
  it('완료하지 않은 임무의 일반 물건은 object다', () => {
    const item = letter()

    expect(judgeFloorItem(item, 0, CARRIER, doneOf(1, 2))).toEqual({ kind: 'object', item })
  })

  it('이미 완료한 임무의 일반 물건은 quest-done이다', () => {
    expect(judgeFloorItem(letter(), 0, CARRIER, doneOf(QUEST_NO))).toEqual({ kind: 'quest-done' })
  })

  it('완료했고 무게도 넘으면 too-heavy다(8행이 9행보다 먼저)', () => {
    const heavy = letter({ weight: TOO_HEAVY })

    expect(judgeFloorItem(heavy, 0, CARRIER, doneOf(QUEST_NO))).toEqual({ kind: 'too-heavy' })
  })

  it('완료했고 type 15면 not-yet다(7행이 9행보다 먼저)', () => {
    const board = letter({ type: 15 })

    expect(judgeFloorItem(board, 0, CARRIER, doneOf(QUEST_NO))).toEqual({ kind: 'not-yet' })
  })

  it('임무 번호가 0이면 완료 여부를 묻지 않는다', () => {
    const plain = letter({ questnum: 0 })

    expect(judgeFloorItem(plain, 0, CARRIER, () => true)).toEqual({ kind: 'object', item: plain })
  })

  it('128번은 줍고 129번은 완료 기록이 없어도 거부한다(D9)', () => {
    const last = letter({ questnum: 128 })

    expect(judgeFloorItem(last, 0, CARRIER, doneOf())).toEqual({ kind: 'object', item: last })
    expect(judgeFloorItem(letter({ questnum: 129 }), 0, CARRIER, doneOf())).toEqual({
      kind: 'quest-done',
    })
  })
})

describe('judgeFloorItem — 임무 금화(D7)', () => {
  it('완료하지 않았으면 money다', () => {
    const item = questCoin(30)

    expect(judgeFloorItem(item, 0, CARRIER, doneOf())).toEqual({ kind: 'money', item })
  })

  it('완료했으면 금액이 범위 밖이어도 quest-done이다', () => {
    expect(judgeFloorItem(questCoin(30), 0, CARRIER, doneOf(QUEST_NO))).toEqual({
      kind: 'quest-done',
    })
    expect(judgeFloorItem(questCoin(-1), 0, CARRIER, doneOf(QUEST_NO))).toEqual({
      kind: 'quest-done',
    })
  })

  it('완료하지 않았고 금액이 범위 밖이면 overflow다', () => {
    expect(judgeFloorItem(questCoin(-1), 0, CARRIER, doneOf())).toEqual({ kind: 'overflow' })
  })
})

describe('resolveGet — 임무 완료 여부 입력', () => {
  it.each([
    { label: '미완료', isQuestDone: doneOf(), kind: 'object' },
    { label: '완료', isQuestDone: doneOf(QUEST_NO), kind: 'quest-done' },
  ])('$label면 $kind다', ({ isQuestDone, kind }) => {
    const outcome = resolveGet({
      room: makeRoom({ items: [letter()] }),
      selector: { kind: 'name', query: '편지' },
      observerFlags: NO_FLAGS,
      observerClass: 0,
      gold: 0,
      carrier: CARRIER,
      isQuestDone,
    })

    expect(outcome.kind).toBe(kind)
  })
})
