import { describe, it, expect } from 'vitest'
import { weightOf, type ContainedObject, type ObjectInstance } from 'shared'
import { buyInvCount, carryState, purchaseInvCount, toWeightNode } from './carryState.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { flagsHex, makeItem, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { OCONTN, OWTLES } from '../world/hexFlags.js'
import { buildStatContext } from '../combat/buildStatContext.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'

/**
 * carryState·toWeightNode — 오라클 weight_ply·count_inv·weight_obj 공식(스펙 §3.3).
 *
 * 무게 재귀는 shared `weightOf`를 그대로 쓴다. 이 테스트는 (1) 플래그 → WeightNode 변환과
 * (2) 착용/미착용·OWTLES·OCONTN 합산 규칙을 단정한다.
 */

/** 내용물 팩토리 — ContainedObject(소유 필드 없음). */
function contained(overrides: Partial<ContainedObject> = {}): ContainedObject {
  // 바닥 아이템 팩토리에서 런타임 id만 뺀다 — 내용물은 소유 필드·instanceId가 없다.
  const { instanceId: _instanceId, ...props } = makeItem('content', 'test-content', NO_FLAGS, [], {
    weight: 1,
  })
  return { ...props, contains: [], ...overrides }
}

function makeLive(inventory: readonly ObjectInstance[]): LiveCharacter {
  return { character: makeCharacter(), inventory }
}

describe('toWeightNode', () => {
  it('OWTLES가 없으면 weightless false, 무게를 그대로 싣는다', () => {
    expect(toWeightNode(makeItem('i', '돌', NO_FLAGS, [], { weight: 7 }))).toEqual({
      weight: 7,
      weightless: false,
      contents: [],
    })
  })

  it('OWTLES 비트가 있으면 weightless true', () => {
    expect(toWeightNode(makeItem('i', '자루', flagsHex(OWTLES))).weightless).toBe(true)
  })

  it('contains를 재귀로 변환한다(손자까지)', () => {
    const grandchild = makeItem('g', '손자', flagsHex(OWTLES), [], { weight: 3 })
    const child = makeItem('c', '자식', NO_FLAGS, [grandchild], { weight: 2 })
    const root = makeItem('r', '뿌리', NO_FLAGS, [child], { weight: 1 })
    expect(toWeightNode(root)).toEqual({
      weight: 1,
      weightless: false,
      contents: [
        {
          weight: 2,
          weightless: false,
          contents: [{ weight: 3, weightless: true, contents: [] }],
        },
      ],
    })
  })

  it('경계 (a): 비-OWTLES 컨테이너 안의 OWTLES 자식은 서브트리 전체가 빠진다(손자 포함)', () => {
    const grandchild = makeItem('g', '손자', NO_FLAGS, [], { weight: 100 })
    const weightlessChild = makeItem('c', '무게없는자식', flagsHex(OWTLES), [grandchild], {
      weight: 50,
    })
    const heavyChild = makeItem('h', '무거운자식', NO_FLAGS, [], { weight: 4 })
    // 비-OWTLES 자식 안의 OWTLES 손자도 빠진다.
    const nestedWeightless = makeItem(
      'n',
      '중첩',
      NO_FLAGS,
      [makeItem('ng', '무게없는손자', flagsHex(OWTLES), [], { weight: 30 })],
      { weight: 6 },
    )
    const root = makeItem('r', '상자', NO_FLAGS, [weightlessChild, heavyChild, nestedWeightless], {
      weight: 10,
    })
    expect(weightOf(toWeightNode(root))).toBe(10 + 4 + 6)
  })

  it('경계 (b): 최상위가 OWTLES여도 자기 무게 + 비-OWTLES 자식 무게를 반환한다', () => {
    const child = makeItem('c', '자식', NO_FLAGS, [], { weight: 5 })
    const weightlessChild = makeItem('w', '무게없는자식', flagsHex(OWTLES), [], { weight: 9 })
    const root = makeItem('r', '마법자루', flagsHex(OWTLES, OCONTN), [child, weightlessChild], {
      weight: 2,
    })
    expect(weightOf(toWeightNode(root))).toBe(2 + 5)
  })

  it('소유 문서(ObjectInstance)와 내용물(ContainedObject)도 변환한다', () => {
    const doc = makeObjectInstance({
      weight: 3,
      contains: [contained({ weight: 4, flags: flagsHex(OWTLES) })],
    })
    expect(toWeightNode(doc)).toEqual({
      weight: 3,
      weightless: false,
      contents: [{ weight: 4, weightless: true, contents: [] }],
    })
  })

  it('입력을 변형하지 않는다', () => {
    const root = makeItem('r', '상자', NO_FLAGS, [makeItem('c', '자식')], { weight: 1 })
    const snapshot = structuredClone(root)
    toWeightNode(root)
    expect(root).toEqual(snapshot)
  })
})

describe('carryState', () => {
  it('빈 인벤이면 무게 0·개수 0, context는 buildStatContext 결과다', () => {
    const live = makeLive([])
    expect(carryState(live, NO_FLAGS)).toEqual({
      weightCarried: 0,
      invCount: 0,
      context: buildStatContext(live, NO_FLAGS),
    })
  })

  it('미착용 일반 아이템은 weightOf 합과 개수 1씩을 더한다', () => {
    const live = makeLive([
      makeObjectInstance({ _id: 'a', weight: 3 }),
      makeObjectInstance({ _id: 'b', weight: 4 }),
    ])
    const state = carryState(live, NO_FLAGS)
    expect(state.weightCarried).toBe(7)
    expect(state.invCount).toBe(2)
  })

  it('미착용 OCONTN 컨테이너는 shotscur를 개수에 더한다', () => {
    const bag = makeObjectInstance({
      _id: 'bag',
      weight: 2,
      shotscur: 3,
      flags: flagsHex(OCONTN),
      contains: [contained({ weight: 1 }), contained({ weight: 1 }), contained({ weight: 1 })],
    })
    const state = carryState(makeLive([bag]), NO_FLAGS)
    expect(state.invCount).toBe(1 + 3)
    expect(state.weightCarried).toBe(2 + 3)
  })

  it('OCONTN이 아닌 미착용 아이템의 shotscur는 개수에 더하지 않는다', () => {
    const wand = makeObjectInstance({ _id: 'wand', shotscur: 9 })
    expect(carryState(makeLive([wand]), NO_FLAGS).invCount).toBe(1)
  })

  it('미착용 OWTLES 아이템은 무게 합에서 제외된다(개수에는 포함)', () => {
    const holding = makeObjectInstance({
      _id: 'holding',
      weight: 20,
      shotscur: 1,
      flags: flagsHex(OWTLES, OCONTN),
      contains: [contained({ weight: 30 })],
    })
    const rock = makeObjectInstance({ _id: 'rock', weight: 5 })
    const state = carryState(makeLive([holding, rock]), NO_FLAGS)
    expect(state.weightCarried).toBe(5)
    expect(state.invCount).toBe(2 + 1)
  })

  it('착용 OWTLES 컨테이너는 내용물 포함 무게를 센다', () => {
    const worn = makeObjectInstance({
      _id: 'worn',
      weight: 20,
      shotscur: 1,
      slot: 0,
      equipped: true,
      flags: flagsHex(OWTLES, OCONTN),
      contains: [contained({ weight: 30 })],
    })
    expect(carryState(makeLive([worn]), NO_FLAGS).weightCarried).toBe(50)
  })

  it('착용품은 개수 1씩 들어가고 OCONTN shotscur는 더하지 않는다', () => {
    const wornBag = makeObjectInstance({
      _id: 'wb',
      slot: 0,
      equipped: true,
      shotscur: 5,
      flags: flagsHex(OCONTN),
    })
    const wornArmor = makeObjectInstance({ _id: 'wa', slot: 1, equipped: true })
    const loose = makeObjectInstance({ _id: 'l' })
    expect(carryState(makeLive([wornBag, wornArmor, loose]), NO_FLAGS).invCount).toBe(3)
  })

  it('입력 라이브 엔트리를 변형하지 않는다', () => {
    const live = makeLive([makeObjectInstance({ contains: [contained()] })])
    const snapshot = structuredClone(live)
    carryState(live, NO_FLAGS)
    expect(live).toEqual(snapshot)
  })
})

describe('buyInvCount — 사 전용 개수(착용 수 + min(200, 미착용 수), count_inv(ply, 0))', () => {
  function worn(n: number): ObjectInstance[] {
    return Array.from({ length: n }, (_, i) =>
      makeObjectInstance({ _id: `w${i}`, slot: i, equipped: true }),
    )
  }
  function loose(n: number): ObjectInstance[] {
    return Array.from({ length: n }, (_, i) => makeObjectInstance({ _id: `l${i}` }))
  }

  it('빈 인벤이면 0', () => {
    expect(buyInvCount([])).toBe(0)
  })

  it('착용 2 + 미착용 3 → 5', () => {
    expect(buyInvCount([...worn(2), ...loose(3)])).toBe(5)
  })

  it('미착용 250이면 미착용은 200으로 잘리고 착용 수를 더한다', () => {
    expect(buyInvCount([...worn(4), ...loose(250)])).toBe(204)
  })

  it('미착용 정확히 200이면 자르지 않는다(경계)', () => {
    expect(buyInvCount(loose(200))).toBe(200)
  })

  it('내용물 있는 보따리 1개는 1로 센다(OCONTN shotscur 제외)', () => {
    const bag = makeObjectInstance({
      _id: 'bag',
      shotscur: 7,
      flags: flagsHex(OCONTN),
      contains: [contained(), contained()],
    })
    expect(buyInvCount([bag])).toBe(1)
  })

  it('입력을 변형하지 않는다', () => {
    const inventory = [...worn(1), ...loose(1)]
    const snapshot = structuredClone(inventory)
    buyInvCount(inventory)
    expect(inventory).toEqual(snapshot)
  })
})

describe('purchaseInvCount — 몬스터 구입 전용 개수(미착용 수 + 미착용 OCONTN shotscur, count_inv(ply, -1))', () => {
  function worn(n: number): ObjectInstance[] {
    return Array.from({ length: n }, (_, i) =>
      makeObjectInstance({ _id: `w${i}`, slot: i, equipped: true }),
    )
  }
  function loose(n: number): ObjectInstance[] {
    return Array.from({ length: n }, (_, i) => makeObjectInstance({ _id: `l${i}` }))
  }

  it('빈 인벤이면 0', () => {
    expect(purchaseInvCount([])).toBe(0)
  })

  it('착용품은 세지 않는다(c10:564는 착용 수를 더하지 않는다)', () => {
    expect(purchaseInvCount([...worn(3), ...loose(2)])).toBe(2)
  })

  it('미착용 보따리는 1 + shotscur로 센다', () => {
    const bag = makeObjectInstance({
      _id: 'bag',
      shotscur: 7,
      flags: flagsHex(OCONTN),
      contains: [contained(), contained()],
    })
    expect(purchaseInvCount([bag, ...loose(1)])).toBe(9)
  })

  it('착용한 보따리는 내용물까지 세지 않는다', () => {
    const bag = makeObjectInstance({
      _id: 'bag',
      slot: 0,
      equipped: true,
      shotscur: 7,
      flags: flagsHex(OCONTN),
    })
    expect(purchaseInvCount([bag])).toBe(0)
  })

  it('합계는 200으로 자른다(files1.c:108 MIN(200, total))', () => {
    expect(purchaseInvCount(loose(250))).toBe(200)
  })

  it('입력을 변형하지 않는다', () => {
    const inventory = [...worn(1), ...loose(1)]
    const snapshot = structuredClone(inventory)
    purchaseInvCount(inventory)
    expect(inventory).toEqual(snapshot)
  })
})
