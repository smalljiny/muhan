import { describe, it, expect } from 'vitest'
import { maxWeight, type CarrierState, type ContainedObject, type ObjectInstance } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { MGUARD, OCONTN, OINVIS, PBLIND, PDINVI } from '../world/hexFlags.js'
import {
  flagsHex,
  makeCreature,
  makeItem,
  makeRoom,
  NO_FLAGS,
} from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { toContainedObject } from './containedConversion.js'
import { carryState } from './carryState.js'
import { MONEY } from './taxonomy.js'
import { resolveTake, type TakeInput } from './take.js'

/**
 * 꺼내기 판정 게이트 표 — 오라클 `get` 2인자 분기(command2.c:818-893)의 행마다 앞 게이트를 모두 통과하는
 * 입력으로 그 행의 결과를 고정한다(다층 guard 원칙). 기본 입력은 모든 게이트를 통과하는 소지 컨테이너 꺼내기다.
 */

const BAG_FLAGS = flagsHex(OCONTN)

/** 빈 소지품의 실제 소지 상태 — 무게·개수 모두 여유가 있다. */
const ROOMY: CarrierState = carryState({ character: makeCharacter(), inventory: [] }, NO_FLAGS)
/** 무게가 꽉 찬 소지 상태 — 무게가 1이라도 있으면 넘친다. 개수는 여유가 있다. */
const HEAVY: CarrierState = { ...ROOMY, weightCarried: maxWeight(ROOMY.context) }
/** 개수 상한을 넘은 소지 상태(151 > 150). 무게는 여유가 있다. */
const CROWDED: CarrierState = { ...ROOMY, invCount: 151 }

function contained(overrides: Partial<ObjectInstance> = {}): ContainedObject {
  return toContainedObject(
    makeObjectInstance({ name: '장검', keys: ['검'], weight: 10, ...overrides }),
  )
}

function coin(value = 30): ContainedObject {
  return contained({ name: '30냥', keys: [], type: MONEY, value, weight: 1 })
}

function bag(contains: readonly ContainedObject[], overrides: Partial<ObjectInstance> = {}) {
  return makeObjectInstance({
    _id: 'obj-bag',
    name: '자루',
    keys: ['자루'],
    flags: BAG_FLAGS,
    shotsmax: 5,
    shotscur: contains.length,
    contains: [...contains],
    ...overrides,
  })
}

function input(overrides: Partial<TakeInput> = {}): TakeInput {
  return {
    inventory: [bag([contained()])],
    room: makeRoom(),
    container: { kind: 'name', query: '자루' },
    object: { query: '장검' },
    observerFlags: NO_FLAGS,
    gold: 0,
    carrier: ROOMY,
    ...overrides,
  }
}

describe('resolveTake — 게이트 순서(command2.c:818-893)', () => {
  it('1행 container-not-found — 소지·바닥·착용 어디에도 없다(841)', () => {
    expect(resolveTake(input({ inventory: [] }))).toEqual({ kind: 'container-not-found' })
  })

  it('2행 not-container — OCONTN이 아니면 거부(846)', () => {
    const plain = bag([contained()], { flags: NO_FLAGS })
    expect(resolveTake(input({ inventory: [plain] }))).toEqual({ kind: 'not-container' })
  })

  it('2행이 3행보다 먼저다 — 내용물이 없어도 not-container', () => {
    const plain = bag([], { flags: NO_FLAGS })
    expect(resolveTake(input({ inventory: [plain] }))).toEqual({ kind: 'not-container' })
  })

  it('3행 object-not-found — 내용물에 그 이름이 없다(862)', () => {
    expect(resolveTake(input({ inventory: [bag([])] }))).toEqual({ kind: 'object-not-found' })
    expect(resolveTake(input({ object: { query: '방패' } }))).toEqual({
      kind: 'object-not-found',
    })
  })

  it('3행 — 바닥 컨테이너 내용물에 그 이름이 없어도 object-not-found', () => {
    const box = makeItem('i-box', '자루', BAG_FLAGS, [makeItem('i-shield', '방패')], {
      shotsmax: 5,
      shotscur: 1,
    })
    const outcome = resolveTake(input({ inventory: [], room: makeRoom({ items: [box] }) }))
    expect(outcome).toEqual({ kind: 'object-not-found' })
  })

  it('3행 — OINVIS 내용물은 PDINVI 없는 관찰자에게 후보가 아니다', () => {
    const hidden = contained({ flags: flagsHex(OINVIS) })
    expect(resolveTake(input({ inventory: [bag([hidden])] }))).toEqual({
      kind: 'object-not-found',
    })
  })

  it('3행 — PDINVI 관찰자는 OINVIS 내용물을 꺼낸다', () => {
    const hidden = contained({ flags: flagsHex(OINVIS) })
    const container = bag([hidden])
    expect(
      resolveTake(input({ inventory: [container], observerFlags: flagsHex(PDINVI) })),
    ).toMatchObject({ kind: 'take', source: { index: 0, content: hidden } })
  })

  it('3행 — 가시성 게이트는 매칭 앞이라 OINVIS 내용물은 서수 슬롯을 쓰지 않는다', () => {
    const hidden = contained({ flags: flagsHex(OINVIS), name: '장검 하나' })
    const visible = contained({ name: '장검 둘' })
    const outcome = resolveTake(input({ inventory: [bag([hidden, visible])] }))
    expect(outcome).toMatchObject({ kind: 'take', source: { index: 1, content: visible } })
  })

  it('3행 — 별칭(keys)과 서수로 고른다', () => {
    const first = contained({ name: '장검 하나' })
    const second = contained({ name: '장검 둘' })
    const outcome = resolveTake(
      input({ inventory: [bag([first, second])], object: { query: '검', ordinal: 2 } }),
    )
    expect(outcome).toMatchObject({ kind: 'take', source: { index: 1, content: second } })
  })

  it('4행 overflow — 금화 가산이 안전한 정수를 넘으면 단일 꺼내기는 거부(#196 D12)', () => {
    const outcome = resolveTake(
      input({
        inventory: [bag([coin(10)])],
        object: { query: '30냥' },
        gold: Number.MAX_SAFE_INTEGER - 5,
      }),
    )
    expect(outcome).toEqual({ kind: 'overflow' })
  })

  it('4행 money — 금화는 무게·개수를 보지 않는다(#196 D5, §3.7)', () => {
    const money = coin()
    const container = bag([money])
    for (const carrier of [HEAVY, CROWDED]) {
      expect(
        resolveTake(input({ inventory: [container], object: { query: '30냥' }, carrier })),
      ).toEqual({
        kind: 'money',
        source: { location: 'carried', container, content: money, index: 0 },
      })
    }
  })

  it('4행 money — 바닥 컨테이너의 금화도 무게를 보지 않는다', () => {
    const money = makeItem('i-coin', '30냥', NO_FLAGS, [], { type: MONEY, value: 30 })
    const container = makeItem('i-box', '상자', BAG_FLAGS, [money], { shotsmax: 5, shotscur: 1 })
    const outcome = resolveTake(
      input({
        inventory: [],
        room: makeRoom({ items: [container] }),
        container: { kind: 'name', query: '상자' },
        object: { query: '30냥' },
        carrier: HEAVY,
      }),
    )
    expect(outcome).toEqual({
      kind: 'money',
      source: { location: 'floor', container, content: money, index: 0 },
    })
  })

  it('5행 too-heavy — 바닥 컨테이너는 무게를 본다(866)', () => {
    const sword = makeItem('i-sword', '장검', NO_FLAGS, [], { weight: 10 })
    const container = makeItem('i-box', '상자', BAG_FLAGS, [sword], { shotsmax: 5, shotscur: 1 })
    const outcome = resolveTake(
      input({
        inventory: [],
        room: makeRoom({ items: [container] }),
        container: { kind: 'name', query: '상자' },
        carrier: HEAVY,
      }),
    )
    expect(outcome).toEqual({ kind: 'too-heavy' })
  })

  it('5행 — 소지·착용 컨테이너는 무거워도 통과한다(이미 무게에 들어 있다)', () => {
    const carried = bag([contained()])
    const worn = bag([contained()], { equipped: true, slot: 4 })
    expect(resolveTake(input({ inventory: [carried], carrier: HEAVY }))).toMatchObject({
      kind: 'take',
      source: { location: 'carried' },
    })
    expect(resolveTake(input({ inventory: [worn], carrier: HEAVY }))).toMatchObject({
      kind: 'take',
      source: { location: 'worn' },
    })
  })

  it('5행 too-heavy — 개수 150 초과는 컨테이너 위치와 상관없이 거부한다(867)', () => {
    const worn = bag([contained()], { equipped: true, slot: 4 })
    const sword = makeItem('i-sword', '장검')
    const box = makeItem('i-box', '상자', BAG_FLAGS, [sword], { shotsmax: 5, shotscur: 1 })
    expect(resolveTake(input({ carrier: CROWDED }))).toEqual({ kind: 'too-heavy' })
    expect(resolveTake(input({ inventory: [worn], carrier: CROWDED }))).toEqual({
      kind: 'too-heavy',
    })
    expect(
      resolveTake(
        input({
          inventory: [],
          room: makeRoom({ items: [box] }),
          container: { kind: 'name', query: '상자' },
          carrier: CROWDED,
        }),
      ),
    ).toEqual({ kind: 'too-heavy' })
  })

  it('5행 — 개수 경계는 strict `>`다(150은 통과)', () => {
    const outcome = resolveTake(input({ carrier: { ...ROOMY, invCount: 150 } }))
    expect(outcome).toMatchObject({ kind: 'take' })
  })

  it('6행 take — 위치·컨테이너·내용물·내용물 위치를 입력 참조 그대로 싣는다', () => {
    const sword = contained()
    const container = bag([coin(), sword])
    expect(resolveTake(input({ inventory: [container] }))).toEqual({
      kind: 'take',
      source: { location: 'carried', container, content: sword, index: 1 },
    })
  })

  it('6행 take — 바닥 컨테이너는 바닥 아이템 내용물을 싣는다', () => {
    const sword = makeItem('i-sword', '장검')
    const container = makeItem('i-box', '자루', BAG_FLAGS, [sword], { shotsmax: 5, shotscur: 1 })
    const outcome = resolveTake(input({ inventory: [], room: makeRoom({ items: [container] }) }))
    expect(outcome).toEqual({
      kind: 'take',
      source: { location: 'floor', container, content: sword, index: 0 },
    })
  })
})

describe('resolveTake — 없는 게이트 고정', () => {
  it('퀘스트 내용물도 꺼낸다(오라클 2인자 분기에 퀘스트 검사가 없다)', () => {
    const quest = contained({ questnum: 3 })
    expect(resolveTake(input({ inventory: [bag([quest])] }))).toMatchObject({ kind: 'take' })
  })

  it('실명·MGUARD·초인의 돌 게이트가 없다(718-744는 1인자일 때만)', () => {
    const stone = makeItem('i-stone', '초인의 돌', NO_FLAGS, [], { value: 1001, type: 13 })
    const room = makeRoom({
      items: [stone],
      creatures: [makeCreature('c-guard', '경비병', { flags: flagsHex(MGUARD) })],
    })
    const outcome = resolveTake(input({ room, observerFlags: flagsHex(PBLIND) }))
    expect(outcome).toMatchObject({ kind: 'take' })
  })

  it('입력을 변형하지 않는다', () => {
    const base = input()
    const snapshot = structuredClone(base.inventory)
    resolveTake(base)
    expect(base.inventory).toEqual(snapshot)
  })
})
