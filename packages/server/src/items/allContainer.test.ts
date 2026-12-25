import { describe, it, expect } from 'vitest'
import {
  maxWeight,
  type CarrierState,
  type ContainedObject,
  type ItemInstance,
  type ObjectInstance,
} from 'shared'
import { DM } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  OCNDES,
  OCONTN,
  OHIDDN,
  OINVIS,
  ONOTAK,
  OSCENE,
  OWTLES,
  PDINVI,
} from '../world/hexFlags.js'
import { flagsHex, makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { carryState } from './carryState.js'
import { toContainedObject } from './containedConversion.js'
import { ONEWEV } from './flags.js'
import { MONEY } from './taxonomy.js'
import {
  planPutAll,
  planTakeAll,
  type PutAllInput,
  type TakeAllInput,
  type TakeAllOutcome,
} from './allContainer.js'

/**
 * `모두` 넣기 계획 — 오라클 `drop_all_obj`(command2.c:1584-1683)와 그 앞 컨테이너 게이트(1352-1374).
 *
 * 순수 판정만 본다. 상태 변경·전송은 핸들러(`ws/handlers/putAll.ts`) 테스트가 맡는다. 각 행은 앞 게이트를
 * 통과하는 입력으로 만든다(다층 guard 원칙).
 */

const PLAYER = DM - 1
const BAG_FLAGS = flagsHex(OCONTN)
const DEVOUR_FLAGS = flagsHex(OCONTN, OCNDES)

function bag(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-bag',
    name: '자루',
    keys: ['자루'],
    flags: BAG_FLAGS,
    shotsmax: 5,
    ...overrides,
  })
}

function thing(id: string, name: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, name, ...overrides })
}

const SWORD = thing('obj-sword', '장검', { keys: ['검'] })
const SHIELD = thing('obj-shield', '방패')
const DAGGER = thing('obj-dagger', '단검', { keys: ['검'] })

function input(overrides: Partial<PutAllInput> = {}): PutAllInput {
  return {
    inventory: [bag(), SWORD, SHIELD],
    room: makeRoom(),
    container: { kind: 'name', query: '자루' },
    observerFlags: NO_FLAGS,
    observerClass: PLAYER,
    ...overrides,
  }
}

describe('planPutAll — 컨테이너 게이트(단일 넣기와 같은 문구로 전체 거부)', () => {
  it('컨테이너를 못 찾으면 container-not-found다', () => {
    expect(planPutAll(input({ inventory: [SWORD] }))).toEqual({ kind: 'container-not-found' })
  })

  it('OCONTN이 아니면 not-container다(1372)', () => {
    const plain = bag({ flags: NO_FLAGS })
    expect(planPutAll(input({ inventory: [plain, SWORD] }))).toEqual({ kind: 'not-container' })
  })

  it('컨테이너 게이트는 넣을 물건이 없어도 먼저 걸린다(empty보다 앞)', () => {
    expect(planPutAll(input({ inventory: [] }))).toEqual({ kind: 'container-not-found' })
  })
})

describe('planPutAll — 대상 순회(오라클 1605-1650)', () => {
  it('미착용 소지품을 소지품 순서대로 넣고 컨테이너 자신은 뺀다', () => {
    const container = bag()
    const outcome = planPutAll(input({ inventory: [SWORD, container, SHIELD] }))

    expect(outcome).toEqual({
      kind: 'put',
      target: { location: 'carried', container },
      put: [SWORD, SHIELD],
      destroyed: [],
      failed: [],
    })
  })

  it('착용품은 넣지 않는다(first_obj)', () => {
    const helm = thing('obj-helm', '투구', { equipped: true, slot: 0 })
    const outcome = planPutAll(input({ inventory: [bag(), helm, SWORD] }))

    expect(outcome).toMatchObject({ kind: 'put', put: [SWORD] })
  })

  it('PDINVI가 없으면 OINVIS 소지품을 뺀다(1606)', () => {
    const ghost = thing('obj-ghost', '유령검', { flags: flagsHex(OINVIS) })
    const outcome = planPutAll(input({ inventory: [bag(), ghost, SWORD] }))

    expect(outcome).toMatchObject({ kind: 'put', put: [SWORD] })
  })

  it('PDINVI 관찰자는 OINVIS 소지품도 넣는다', () => {
    const ghost = thing('obj-ghost', '유령검', { flags: flagsHex(OINVIS) })
    const outcome = planPutAll(
      input({ inventory: [bag(), ghost, SWORD], observerFlags: flagsHex(PDINVI) }),
    )

    expect(outcome).toMatchObject({ kind: 'put', put: [ghost, SWORD] })
  })

  it('이름 필터(`모든X`)는 name·keys 접두 매칭으로 고른다(소지품 순서 유지)', () => {
    const outcome = planPutAll(input({ inventory: [bag(), SWORD, SHIELD, DAGGER], filter: '검' }))

    expect(outcome).toMatchObject({ kind: 'put', put: [SWORD, DAGGER] })
  })

  it('이름 필터와 맞는 것이 없으면 empty다', () => {
    expect(planPutAll(input({ filter: '활' }))).toEqual({ kind: 'empty' })
  })

  it('컨테이너 말고 소지품이 없으면 empty다', () => {
    expect(planPutAll(input({ inventory: [bag()] }))).toEqual({ kind: 'empty' })
  })

  it('퀘스트 아이템은 class<DM이면 안내 없이 건너뛰고 DM이면 넣는다(1621)', () => {
    const quest = thing('obj-quest', '증표', { questnum: 3 })

    expect(planPutAll(input({ inventory: [bag(), quest, SWORD] }))).toMatchObject({
      put: [SWORD],
      failed: [],
    })
    expect(
      planPutAll(input({ inventory: [bag(), quest, SWORD], observerClass: DM })),
    ).toMatchObject({ put: [quest, SWORD] })
  })

  it('ONEWEV는 계급과 무관하게 안내 없이 건너뛴다(1622)', () => {
    const bound = thing('obj-bound', '귀속검', { flags: flagsHex(ONEWEV) })
    const outcome = planPutAll(input({ inventory: [bag(), bound, SWORD], observerClass: DM }))

    expect(outcome).toMatchObject({ put: [SWORD], failed: [] })
  })

  it('건너뛴 것뿐이면(퀘스트·ONEWEV) empty다', () => {
    const bound = thing('obj-bound', '귀속검', { flags: flagsHex(ONEWEV) })
    expect(planPutAll(input({ inventory: [bag(), bound] }))).toEqual({ kind: 'empty' })
  })

  it('OCONTN 물건은 failed로 세고 계속한다(1623-1626, 중첩 금지)', () => {
    const pouch = thing('obj-pouch', '주머니', { flags: BAG_FLAGS })
    const outcome = planPutAll(input({ inventory: [bag(), pouch, SWORD] }))

    expect(outcome).toMatchObject({ kind: 'put', put: [SWORD], failed: [pouch] })
  })
})

describe('planPutAll — 용량 누적(1636-1640)', () => {
  it('누적 shotscur가 shotsmax에 닿으면 뒤 물건을 failed로 센다(중단하지 않는다)', () => {
    const container = bag({ shotscur: 3 })
    const outcome = planPutAll(input({ inventory: [container, SWORD, SHIELD, DAGGER] }))

    expect(outcome).toMatchObject({ put: [SWORD, SHIELD], failed: [DAGGER] })
  })

  it('이미 가득 찬 컨테이너에 넣을 것이 있으면 all-failed(컨테이너 이름)다', () => {
    expect(planPutAll(input({ inventory: [bag({ shotscur: 5 }), SWORD] }))).toEqual({
      kind: 'all-failed',
      containerName: '자루',
    })
  })

  it('OCONTN 실패뿐이어도 all-failed다', () => {
    const pouch = thing('obj-pouch', '주머니', { flags: BAG_FLAGS })
    expect(planPutAll(input({ inventory: [bag(), pouch] }))).toEqual({
      kind: 'all-failed',
      containerName: '자루',
    })
  })

  it('바닥 컨테이너도 shotscur로 판정하고 target은 room.items 원소 참조다', () => {
    const floor = makeItem('i-bag', '자루', BAG_FLAGS, [], { shotsmax: 2, shotscur: 1 })
    const room = makeRoom({ items: [floor] })
    const outcome = planPutAll(input({ inventory: [SWORD, SHIELD], room }))

    expect(outcome).toMatchObject({ put: [SWORD], failed: [SHIELD] })
    expect(outcome.kind === 'put' && outcome.target.container).toBe(floor)
    expect(floor.shotscur).toBe(1)
  })

  it('착용 컨테이너에도 넣는다(location worn)', () => {
    const worn = bag({ equipped: true, slot: 4 })
    const outcome = planPutAll(input({ inventory: [worn, SWORD] }))

    expect(outcome).toMatchObject({ target: { location: 'worn', container: worn }, put: [SWORD] })
  })
})

describe('planPutAll — OCNDES 소멸(1627-1634, D10)', () => {
  it('OCNDES 컨테이너는 물건을 destroyed로 모으고 용량을 보지 않는다', () => {
    const devour = bag({ flags: DEVOUR_FLAGS, shotsmax: 1, shotscur: 1 })
    const outcome = planPutAll(input({ inventory: [devour, SWORD, SHIELD] }))

    expect(outcome).toEqual({
      kind: 'put',
      target: { location: 'carried', container: devour },
      put: [],
      destroyed: [SWORD, SHIELD],
      failed: [],
    })
  })

  it('OCONTN 물건은 OCNDES 컨테이너에서도 소멸이 아니라 failed다(1623이 1627보다 앞)', () => {
    const pouch = thing('obj-pouch', '주머니', { flags: BAG_FLAGS })
    const devour = bag({ flags: DEVOUR_FLAGS })
    const outcome = planPutAll(input({ inventory: [devour, pouch, SWORD] }))

    expect(outcome).toMatchObject({ put: [], destroyed: [SWORD], failed: [pouch] })
  })
})

describe('planPutAll — 불변', () => {
  it('입력 소지품·컨테이너를 바꾸지 않고 결과는 입력 원소 참조다', () => {
    const container = bag({ shotscur: 1 })
    const inventory = [container, SWORD, SHIELD]
    const snapshot = structuredClone(inventory)

    const outcome = planPutAll(input({ inventory }))

    expect(inventory).toEqual(snapshot)
    expect(container.shotscur).toBe(1)
    expect(outcome.kind === 'put' && outcome.put[0]).toBe(SWORD)
  })
})

// ---------------------------------------------------------------------------
// `모두` 꺼내기 — 오라클 `get_all_obj`(command2.c:1040-1144)와 그 앞 컨테이너 게이트(818-848).
// ---------------------------------------------------------------------------

/** 빈 소지품의 실제 소지 상태 — 무게·개수 모두 여유가 있다. */
const ROOMY: CarrierState = carryState({ character: makeCharacter(), inventory: [] }, NO_FLAGS)
const MAX = maxWeight(ROOMY.context)
/** 무게가 꽉 찬 소지 상태 — 무게가 1이라도 있으면 넘친다. */
const HEAVY: CarrierState = { ...ROOMY, weightCarried: MAX }
/** 개수 상한을 넘은 소지 상태(151 > 150). */
const CROWDED: CarrierState = { ...ROOMY, invCount: 151 }

function content(name: string, overrides: Partial<ObjectInstance> = {}): ContainedObject {
  return toContainedObject(makeObjectInstance({ name, weight: 1, ...overrides }))
}

function coinContent(value: number): ContainedObject {
  return content(`${value}냥`, { type: MONEY, value })
}

function sack(contains: readonly ContainedObject[], overrides: Partial<ObjectInstance> = {}) {
  return bag({ shotscur: contains.length, shotsmax: 200, contains: [...contains], ...overrides })
}

function floorSack(contains: ItemInstance[], overrides: Partial<ItemInstance> = {}): ItemInstance {
  return makeItem('i-sack', '자루', BAG_FLAGS, contains, {
    shotsmax: 200,
    shotscur: contains.length,
    ...overrides,
  })
}

function floorThing(id: string, name: string, overrides: Partial<ItemInstance> = {}) {
  return makeItem(id, name, NO_FLAGS, [], { weight: 1, ...overrides })
}

function takeInput(overrides: Partial<TakeAllInput> = {}): TakeAllInput {
  return {
    inventory: [sack([content('장검')])],
    room: makeRoom(),
    container: { kind: 'name', query: '자루' },
    observerFlags: NO_FLAGS,
    gold: 100,
    carrier: ROOMY,
    ...overrides,
  }
}

/** 성공 결과의 꺼낸 내용물 이름. */
function takenNames(outcome: TakeAllOutcome): readonly string[] {
  return outcome.kind === 'taken' ? outcome.source.contents.map((c) => c.name) : []
}

describe('planTakeAll — 컨테이너 게이트(단일 꺼내기와 같은 문구로 전체 거부)', () => {
  it('컨테이너를 못 찾으면 container-not-found다(841)', () => {
    expect(planTakeAll(takeInput({ inventory: [SWORD] }))).toEqual({
      kind: 'container-not-found',
    })
  })

  it('OCONTN이 아니면 not-container다(846) — 내용물이 비어 있어도 empty보다 앞', () => {
    const plain = sack([], { flags: NO_FLAGS })
    expect(planTakeAll(takeInput({ inventory: [plain] }))).toEqual({ kind: 'not-container' })
  })
})

describe('planTakeAll — 대상(1067-1081)', () => {
  it('내용물을 컨테이너 순서대로 모두 꺼낸다 — 결과는 입력 원소 참조다', () => {
    const a = content('장검')
    const b = content('방패')
    const container = sack([a, b])
    const outcome = planTakeAll(takeInput({ inventory: [container] }))

    expect(outcome).toEqual({
      kind: 'taken',
      source: { location: 'carried', container, contents: [a, b] },
      gold: 0,
      tooHeavy: false,
    })
    expect(outcome.kind === 'taken' && outcome.source.contents[0]).toBe(a)
  })

  it.each([
    ['OSCENE', OSCENE],
    ['ONOTAK', ONOTAK],
    ['OHIDDN', OHIDDN],
  ])('%s 내용물은 대상에서 뺀다(1067-1068)', (_label, flag) => {
    const excluded = content('장면검', { flags: flagsHex(flag) })
    const outcome = planTakeAll(takeInput({ inventory: [sack([excluded, content('방패')])] }))

    expect(takenNames(outcome)).toEqual(['방패'])
  })

  it('PDINVI가 없으면 OINVIS 내용물을 빼고, PDINVI면 넣는다(1069)', () => {
    const ghost = content('유령검', { flags: flagsHex(OINVIS) })
    const inventory = [sack([ghost, content('방패')])]

    expect(takenNames(planTakeAll(takeInput({ inventory })))).toEqual(['방패'])
    expect(
      takenNames(planTakeAll(takeInput({ inventory, observerFlags: flagsHex(PDINVI) }))),
    ).toEqual(['유령검', '방패'])
  })

  it('이름 필터(`모든X`)는 name·keys 접두 매칭으로 고른다(컨테이너 순서 유지)', () => {
    const inventory = [
      sack([content('장검', { keys: ['검'] }), content('방패'), content('단검', { keys: ['검'] })]),
    ]
    expect(takenNames(planTakeAll(takeInput({ inventory, filter: '검' })))).toEqual([
      '장검',
      '단검',
    ])
  })

  it('`모든X`도 제외를 먼저 하고 이름으로 거른다 — 이름이 맞는 OHIDDN 내용물은 고르지 않는다', () => {
    const hidden = content('장검', { flags: flagsHex(OHIDDN) })
    const inventory = [sack([hidden, content('장창')])]

    expect(takenNames(planTakeAll(takeInput({ inventory, filter: '장' })))).toEqual(['장창'])
  })

  it.each<[string, readonly ContainedObject[], string | undefined]>([
    ['빈 컨테이너', [], undefined],
    ['이름 필터와 맞는 것이 없음', [content('장검')], '활'],
    ['제외 대상뿐', [content('장면검', { flags: flagsHex(OSCENE) })], undefined],
  ])('%s이면 empty다("그 안에는 아무것도 없습니다.", 1124)', (_label, contains, filter) => {
    expect(planTakeAll(takeInput({ inventory: [sack(contains)], filter }))).toEqual({
      kind: 'empty',
    })
  })
})

describe('planTakeAll — 무게·개수(1084-1087)', () => {
  it.each<[string, ObjectInstance]>([
    ['소지 컨테이너', sack([content('장검')])],
    ['착용 컨테이너', sack([content('장검')], { equipped: true, slot: 4 })],
  ])('%s에도 무게 게이트를 건다(단일 꺼내기와 다름) — 전부 실패면 all-failed', (_l, container) => {
    expect(planTakeAll(takeInput({ inventory: [container], carrier: HEAVY }))).toEqual({
      kind: 'all-failed',
    })
  })

  it('바닥 컨테이너도 무게를 본다', () => {
    const room = makeRoom({ items: [floorSack([floorThing('i-a', '장검')])] })
    expect(planTakeAll(takeInput({ inventory: [], room, carrier: HEAVY }))).toEqual({
      kind: 'all-failed',
    })
  })

  it('개수 > 150이면 실패다', () => {
    expect(planTakeAll(takeInput({ carrier: CROWDED }))).toEqual({ kind: 'all-failed' })
  })

  it('무게 실패는 건너뛰고 계속한다(heavy++; continue — 중단하지 않는다)', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 5 }
    const anvil = floorThing('i-anvil', '모루', { weight: 100 })
    const room = makeRoom({
      items: [
        floorSack([floorThing('i-a', '장검', { weight: 3 }), anvil, floorThing('i-b', '방패')]),
      ],
    })
    const outcome = planTakeAll(takeInput({ inventory: [], room, carrier }))

    expect(takenNames(outcome)).toEqual(['장검', '방패'])
    expect(outcome).toMatchObject({ tooHeavy: true })
  })

  it('바닥 컨테이너는 앞 성공의 무게가 다음 판정에 누적된다', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 10 }
    const room = makeRoom({
      items: [
        floorSack([
          floorThing('i-a', '장검', { weight: 6 }),
          floorThing('i-b', '방패', { weight: 6 }),
        ]),
      ],
    })
    const outcome = planTakeAll(takeInput({ inventory: [], room, carrier }))

    expect(takenNames(outcome)).toEqual(['장검'])
    expect(outcome).toMatchObject({ tooHeavy: true })
  })

  it('OWTLES 물건은 판정에는 자기 무게를 보지만 꺼낸 뒤 소지 무게에 더하지 않는다', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 10 }
    const room = makeRoom({
      items: [
        floorSack([
          floorThing('i-a', '깃털', { weight: 6, flags: flagsHex(OWTLES) }),
          floorThing('i-b', '방패', { weight: 6 }),
        ]),
      ],
    })

    expect(takenNames(planTakeAll(takeInput({ inventory: [], room, carrier })))).toEqual([
      '깃털',
      '방패',
    ])
  })

  it('소지 컨테이너는 이미 소지 무게에 들어 있어 무게가 누적되지 않는다(weight_ply 재계산)', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 10 }
    const inventory = [sack([content('장검', { weight: 6 }), content('방패', { weight: 6 })])]

    expect(takenNames(planTakeAll(takeInput({ inventory, carrier })))).toEqual(['장검', '방패'])
  })

  it('OWTLES 소지 컨테이너는 소지 무게 밖이라 꺼낸 무게가 누적된다', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 10 }
    const inventory = [
      sack([content('장검', { weight: 6 }), content('방패', { weight: 6 })], {
        flags: flagsHex(OCONTN, OWTLES),
      }),
    ]
    const outcome = planTakeAll(takeInput({ inventory, carrier }))

    expect(takenNames(outcome)).toEqual(['장검'])
    expect(outcome).toMatchObject({ tooHeavy: true })
  })

  it('착용 OWTLES 컨테이너에서 꺼내면 무게가 누적되지 않는다(착용품은 OWTLES여도 센다)', () => {
    const carrier = { ...ROOMY, weightCarried: MAX - 10 }
    const inventory = [
      sack([content('장검', { weight: 6 }), content('방패', { weight: 6 })], {
        flags: flagsHex(OCONTN, OWTLES),
        equipped: true,
        slot: 4,
      }),
    ]
    const outcome = planTakeAll(takeInput({ inventory, carrier }))

    expect(outcome).toMatchObject({ source: { location: 'worn' }, tooHeavy: false })
    expect(takenNames(outcome)).toEqual(['장검', '방패'])
  })

  it('개수는 성공마다 +1(OCONTN이면 +shotscur) 누적된다 — 위치와 무관', () => {
    const carrier = { ...ROOMY, invCount: 149 }
    const inventory = [sack([content('장검'), content('방패'), content('단검')])]
    const outcome = planTakeAll(takeInput({ inventory, carrier }))

    expect(takenNames(outcome)).toEqual(['장검', '방패'])
    expect(outcome).toMatchObject({ tooHeavy: true })

    const pouch = content('주머니', { flags: BAG_FLAGS, shotscur: 1 })
    const withPouch = [sack([pouch, content('방패')])]
    expect(takenNames(planTakeAll(takeInput({ inventory: withPouch, carrier })))).toEqual([
      '주머니',
    ])
  })
})

describe('planTakeAll — 금화(#196 D5·D12)', () => {
  it('금화는 무게·개수를 보지 않고 합산한다', () => {
    const inventory = [sack([coinContent(30), content('장검'), coinContent(20)])]
    const heavyAndCrowded = { ...HEAVY, invCount: 151 }
    const outcome = planTakeAll(takeInput({ inventory, carrier: heavyAndCrowded }))

    expect(takenNames(outcome)).toEqual(['30냥', '20냥'])
    expect(outcome).toMatchObject({ gold: 50, tooHeavy: true })
  })

  it('금화 overflow는 안내 없이 건너뛰고 앞 금화가 누적된 소지금으로 판정한다', () => {
    const inventory = [sack([coinContent(30), coinContent(30), content('장검')])]
    const outcome = planTakeAll(takeInput({ inventory, gold: Number.MAX_SAFE_INTEGER - 50 }))

    expect(takenNames(outcome)).toEqual(['30냥', '장검'])
    expect(outcome).toMatchObject({ gold: 30, tooHeavy: false })
  })

  it('overflow 금화뿐이면 empty다(안내하는 실패가 없다)', () => {
    const inventory = [sack([coinContent(30)])]
    expect(planTakeAll(takeInput({ inventory, gold: Number.MAX_SAFE_INTEGER }))).toEqual({
      kind: 'empty',
    })
  })
})

describe('planTakeAll — 위치·불변', () => {
  it('바닥 컨테이너면 source는 room.items 원소와 그 내용물 참조다', () => {
    const a = floorThing('i-a', '장검')
    const floor = floorSack([a])
    const room = makeRoom({ items: [floor] })
    const outcome = planTakeAll(takeInput({ inventory: [], room }))

    expect(outcome).toMatchObject({ source: { location: 'floor' } })
    expect(outcome.kind === 'taken' && outcome.source.container).toBe(floor)
    expect(outcome.kind === 'taken' && outcome.source.contents[0]).toBe(a)
  })

  it('착용 컨테이너는 location worn이다', () => {
    const worn = sack([content('장검')], { equipped: true, slot: 4 })
    expect(planTakeAll(takeInput({ inventory: [worn] }))).toMatchObject({
      source: { location: 'worn', container: worn },
    })
  })

  it('입력 소지품·컨테이너·방을 바꾸지 않는다', () => {
    const inventory = [sack([content('장검'), coinContent(30)])]
    const floor = floorSack([floorThing('i-a', '방패')])
    const room = makeRoom({ items: [floor] })
    const snapshot = structuredClone({ inventory, items: room.items })

    planTakeAll(takeInput({ inventory, room }))
    planTakeAll(takeInput({ inventory: [], room }))

    expect({ inventory, items: room.items }).toEqual(snapshot)
  })
})
