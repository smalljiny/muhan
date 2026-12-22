import { describe, it, expect } from 'vitest'
import {
  maxWeight,
  type CarrierState,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
} from 'shared'
import { flagsHex, makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { OCONTN, ONOTAK, OWTLES } from '../world/hexFlags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { carryState } from './carryState.js'
import { resolveGet, type GetInput } from './get.js'

/**
 * 일반 아이템 줍기 게이트 — spec §3.3 7~10행(MONEY 분기 뒤).
 *
 * 7행 `type > 14` → not-yet, 8행 무게·개수(`canCarry(.., 'get')`) → too-heavy, 9행 완료한 임무 →
 * quest-done, 10행 → object{item}. 각 거부는 앞선 게이트(1~6행과 이 표의 앞 행)를 모두 통과하는
 * 입력으로 만든다(`.harness/rules/testing.md` 다층 guard 원칙).
 *
 * 소지 상한은 빈 인벤 캐릭터의 실제 `carryState` 컨텍스트로 구한다. 상한 공식 자체는
 * shared `maxWeight` 테스트가 기준이고, 여기서는 게이트가 그 값과 `==`·`+1`에서 갈리는지만 본다.
 */

const MONEY_TYPE = 10
const GET_COUNT_LIMIT = 150

const CHARACTER = makeCharacter()
const EMPTY_CARRIER: CarrierState = carryState({ character: CHARACTER, inventory: [] }, NO_FLAGS)
const LIMIT = maxWeight(EMPTY_CARRIER.context)

/** 손으로 쓴 소지 상태 — 게이트 경계만 볼 때 쓴다(컨텍스트는 실제 값 재사용). */
function carrierWith(weightCarried: number, invCount = 0): CarrierState {
  return { ...EMPTY_CARRIER, weightCarried, invCount }
}

/** 방 바닥 일반 아이템(type 5, 단검) — 모든 게이트를 통과하는 기본값. */
function makeThing(overrides: Partial<ItemInstance> = {}): ItemInstance {
  return {
    ...makeItem('i-dagger', '단검'),
    keys: ['단검'],
    type: 5,
    value: 30,
    weight: 10,
    ...overrides,
  }
}

function inputFor(item: ItemInstance, carrier: CarrierState, query = '단검'): GetInput {
  const room: RoomNode = makeRoom({ items: [item] })
  return {
    room,
    selector: { kind: 'name', query },
    observerFlags: NO_FLAGS,
    observerClass: 0,
    gold: 0,
    carrier,
    isQuestDone: () => false,
  }
}

describe('resolveGet — 10행 object(성공)', () => {
  it('여유 있는 소지자가 일반 아이템을 주우면 room.items의 같은 참조를 object로 돌려준다', () => {
    const thing = makeThing()
    const input = inputFor(thing, EMPTY_CARRIER)

    const outcome = resolveGet(input)

    expect(outcome).toEqual({ kind: 'object', item: thing })
    expect(outcome.kind === 'object' && outcome.item).toBe(thing)
  })

  it('room.items를 변형하지 않는다', () => {
    const thing = makeThing()
    const input = inputFor(thing, EMPTY_CARRIER)
    const before = [...input.room.items]

    resolveGet(input)

    expect(input.room.items).toEqual(before)
    expect(input.room.items[0]).toBe(thing)
  })
})

describe('resolveGet — 7행 type > 14 → not-yet(D10)', () => {
  it('type 14는 통과한다(저장 스키마 상한)', () => {
    expect(resolveGet(inputFor(makeThing({ type: 14 }), EMPTY_CARRIER)).kind).toBe('object')
  })

  it('type 15는 not-yet', () => {
    expect(resolveGet(inputFor(makeThing({ type: 15 }), EMPTY_CARRIER))).toEqual({
      kind: 'not-yet',
    })
  })

  it('type 15는 무게 초과여도 not-yet(7행이 8행보다 먼저)', () => {
    const heavy = makeThing({ type: 15, weight: LIMIT + 1 })

    expect(resolveGet(inputFor(heavy, EMPTY_CARRIER))).toEqual({ kind: 'not-yet' })
  })

  it('ONOTAK인 type 15는 not-takeable(5행이 7행보다 먼저)', () => {
    const scenery = makeThing({ type: 15, flags: flagsHex(ONOTAK) })

    expect(resolveGet(inputFor(scenery, EMPTY_CARRIER))).toEqual({ kind: 'not-takeable' })
  })
})

describe('resolveGet — 8행 too-heavy(무게·개수)', () => {
  it('weightCarried + 무게 == 상한이면 통과한다', () => {
    const thing = makeThing({ weight: 10 })

    expect(resolveGet(inputFor(thing, carrierWith(LIMIT - 10))).kind).toBe('object')
  })

  it('weightCarried + 무게 == 상한 + 1이면 too-heavy', () => {
    const thing = makeThing({ weight: 10 })

    expect(resolveGet(inputFor(thing, carrierWith(LIMIT - 9)))).toEqual({ kind: 'too-heavy' })
  })

  it('invCount 150이면 통과한다', () => {
    expect(resolveGet(inputFor(makeThing(), carrierWith(0, GET_COUNT_LIMIT))).kind).toBe('object')
  })

  it('invCount 151이면 too-heavy', () => {
    expect(resolveGet(inputFor(makeThing(), carrierWith(0, GET_COUNT_LIMIT + 1)))).toEqual({
      kind: 'too-heavy',
    })
  })

  it('MONEY는 소지 상한을 넘어도 money(D7)', () => {
    const coin = makeThing({ type: MONEY_TYPE, keys: ['동전'], value: 5, weight: 1 })
    const full = carrierWith(LIMIT, GET_COUNT_LIMIT + 1)

    expect(resolveGet(inputFor(coin, full, '동전'))).toEqual({ kind: 'money', item: coin })
  })

  it('MONEY 금액 위반은 소지 상한과 무관하게 여전히 overflow', () => {
    const coin = makeThing({ type: MONEY_TYPE, keys: ['동전'], value: -1, weight: 1 })

    expect(resolveGet(inputFor(coin, carrierWith(LIMIT), '동전'))).toEqual({ kind: 'overflow' })
  })
})

describe('resolveGet — 9행 완료한 임무 → quest-done', () => {
  it('questnum 1이면 처음에는 object, 이미 완료했으면 quest-done', () => {
    const quest = makeThing({ questnum: 1 })
    const input = inputFor(quest, EMPTY_CARRIER)

    expect(resolveGet(input)).toEqual({ kind: 'object', item: quest })
    expect(resolveGet({ ...input, isQuestDone: () => true })).toEqual({ kind: 'quest-done' })
  })

  it('완료한 questnum 1이고 무게 초과면 too-heavy(8행이 9행보다 먼저)', () => {
    const quest = makeThing({ questnum: 1, weight: LIMIT + 1 })
    const input = { ...inputFor(quest, EMPTY_CARRIER), isQuestDone: () => true }

    expect(resolveGet(input)).toEqual({ kind: 'too-heavy' })
  })
})

describe('resolveGet — 대상 아이템 OWTLES 경계', () => {
  /**
   * (i) 비-OWTLES 컨테이너(10) 안에 OWTLES 자식(50, 손자 100)과 비-OWTLES 자식(4)이 있다.
   * OWTLES 서브트리를 빼면 대상 무게는 14다.
   */
  function chestWithWeightlessChild(childFlags: string): ItemInstance {
    const grandchild = makeItem('g', '손자', NO_FLAGS, [], { weight: 100 })
    const weightlessChild = makeItem('c', '무게없는자루', childFlags, [grandchild], { weight: 50 })
    const plainChild = makeItem('p', '돌', NO_FLAGS, [], { weight: 4 })
    return makeThing({
      name: '상자',
      keys: ['상자'],
      weight: 10,
      contains: [weightlessChild, plainChild],
    })
  }

  it('(i) OWTLES 자식 서브트리를 빼면 상한과 같은 대상은 object', () => {
    const chest = chestWithWeightlessChild(flagsHex(OWTLES))

    expect(resolveGet(inputFor(chest, carrierWith(LIMIT - 14), '상자')).kind).toBe('object')
  })

  it('(i) 같은 입력에서 자식의 OWTLES만 해제하면 too-heavy', () => {
    const chest = chestWithWeightlessChild(NO_FLAGS)

    expect(resolveGet(inputFor(chest, carrierWith(LIMIT - 14), '상자'))).toEqual({
      kind: 'too-heavy',
    })
  })

  /** (ii) 대상 자신이 OWTLES인 컨테이너(5) + 비-OWTLES 자식(7) = 12. */
  function weightlessBag(): ItemInstance {
    const child = makeItem('c', '돌', NO_FLAGS, [], { weight: 7 })
    return makeThing({
      name: '자루',
      keys: ['자루'],
      weight: 5,
      flags: flagsHex(OWTLES),
      contains: [child],
    })
  }

  it('(ii) 대상이 OWTLES여도 자기 무게 + 비-OWTLES 자식 무게가 상한과 같으면 object', () => {
    expect(resolveGet(inputFor(weightlessBag(), carrierWith(LIMIT - 12), '자루')).kind).toBe(
      'object',
    )
  })

  it('(ii) 대상이 OWTLES여도 자기 무게 + 비-OWTLES 자식 무게가 상한 + 1이면 too-heavy', () => {
    expect(resolveGet(inputFor(weightlessBag(), carrierWith(LIMIT - 11), '자루'))).toEqual({
      kind: 'too-heavy',
    })
  })
})

describe('resolveGet — 실제 carryState로 만든 소지 인벤 경계', () => {
  function liveWith(inventory: readonly ObjectInstance[]): LiveCharacter {
    return { character: CHARACTER, inventory }
  }

  function carrierOf(inventory: readonly ObjectInstance[]): CarrierState {
    return carryState(liveWith(inventory), NO_FLAGS)
  }

  /**
   * (iii) 착용 1개 + 미착용 147개 + 미착용 OCONTN 컨테이너 1개 = 149개. 무게는 모두 0이라 개수만 본다.
   * 착용 상태로 바꾸는 대상은 컨테이너다.
   */
  function countInventory(container: Partial<ObjectInstance>): ObjectInstance[] {
    const worn = makeObjectInstance({ _id: 'a-worn', weight: 0, equipped: true, slot: 1 })
    const loose = Array.from({ length: 147 }, (_, i) =>
      makeObjectInstance({ _id: `b-${String(i).padStart(3, '0')}`, weight: 0 }),
    )
    const box = makeObjectInstance({
      _id: 'c-box',
      weight: 0,
      flags: flagsHex(OCONTN),
      ...container,
    })
    return [worn, ...loose, box]
  }

  it('(iii) 미착용 OCONTN shotscur 1 → invCount 150이면 object', () => {
    const carrier = carrierOf(countInventory({ shotscur: 1 }))

    expect(carrier.invCount).toBe(150)
    expect(resolveGet(inputFor(makeThing(), carrier)).kind).toBe('object')
  })

  it('(iii) 미착용 OCONTN shotscur 2 → invCount 151이면 too-heavy', () => {
    const carrier = carrierOf(countInventory({ shotscur: 2 }))

    expect(carrier.invCount).toBe(151)
    expect(resolveGet(inputFor(makeThing(), carrier))).toEqual({ kind: 'too-heavy' })
  })

  it('(iii) 같은 컨테이너를 착용하면 shotscur가 가산되지 않아 object', () => {
    const carrier = carrierOf(countInventory({ shotscur: 2, equipped: true, slot: 2 }))

    expect(carrier.invCount).toBe(149)
    expect(resolveGet(inputFor(makeThing(), carrier)).kind).toBe('object')
  })

  /** (iv) OWTLES 컨테이너(5) + 비-OWTLES 내용물(20). 대상 무게는 상한 그대로. */
  function weightlessContainer(worn: Partial<ObjectInstance>): ObjectInstance {
    // 내용물은 소유 필드·instanceId가 없다 — 바닥 아이템 팩토리에서 런타임 id만 뺀다.
    const { instanceId: _instanceId, ...contained } = makeItem('content', '돌', NO_FLAGS, [], {
      weight: 20,
    })
    return makeObjectInstance({
      _id: 'w-bag',
      weight: 5,
      flags: flagsHex(OWTLES),
      contains: [contained],
      ...worn,
    })
  }

  it('(iv) 비-OWTLES 내용물을 가진 OWTLES 컨테이너가 미착용이면 소지 무게에서 빠져 object', () => {
    const carrier = carrierOf([weightlessContainer({})])
    const thing = makeThing({ weight: LIMIT })

    expect(carrier.weightCarried).toBe(0)
    expect(resolveGet(inputFor(thing, carrier)).kind).toBe('object')
  })

  it('(iv) 같은 컨테이너를 착용하면 자기 무게 + 비-OWTLES 내용물 무게가 더해져 too-heavy', () => {
    const carrier = carrierOf([weightlessContainer({ equipped: true, slot: 1 })])
    const thing = makeThing({ weight: LIMIT })

    expect(carrier.weightCarried).toBe(25)
    expect(resolveGet(inputFor(thing, carrier))).toEqual({ kind: 'too-heavy' })
  })
})

/** 개체 id 지목 — 해석된 일반 아이템에 7~10행이 이름 경로와 똑같이 적용된다. */
describe('resolveGet — instanceId 지목(일반 아이템)', () => {
  function byIdInput(item: ItemInstance, carrier: CarrierState): GetInput {
    return {
      ...inputFor(item, carrier),
      selector: { kind: 'instance', instanceId: item.instanceId },
    }
  }

  it('id로 지목한 일반 아이템은 room.items의 같은 참조를 object로 돌려준다', () => {
    const thing = makeThing()
    const input = byIdInput(thing, EMPTY_CARRIER)

    const outcome = resolveGet(input)

    expect(outcome).toEqual({ kind: 'object', item: thing })
    expect(outcome.kind === 'object' && outcome.item).toBe(input.room.items[0])
  })

  it('id로 지목한 아이템이 상한 + 1이면 too-heavy', () => {
    const thing = makeThing({ weight: 10 })

    expect(resolveGet(byIdInput(thing, carrierWith(LIMIT - 9)))).toEqual({ kind: 'too-heavy' })
  })

  it('id로 지목한 questnum 1 아이템은 처음이면 object, 이미 완료했으면 quest-done', () => {
    const quest = makeThing({ questnum: 1 })
    const input = byIdInput(quest, EMPTY_CARRIER)

    expect(resolveGet(input)).toEqual({ kind: 'object', item: quest })
    expect(resolveGet({ ...input, isQuestDone: () => true })).toEqual({ kind: 'quest-done' })
  })

  it('id로 지목한 type 15 아이템은 not-yet', () => {
    expect(resolveGet(byIdInput(makeThing({ type: 15 }), EMPTY_CARRIER))).toEqual({
      kind: 'not-yet',
    })
  })

  it('id로 지목한 ONOTAK 아이템은 not-takeable', () => {
    const thing = makeThing({ flags: flagsHex(ONOTAK) })

    expect(resolveGet(byIdInput(thing, EMPTY_CARRIER))).toEqual({ kind: 'not-takeable' })
  })
})
