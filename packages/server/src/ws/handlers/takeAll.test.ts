import { describe, it, expect } from 'vitest'
import {
  maxWeight,
  type ClientCommand,
  type ContainedObject,
  type ItemInstance,
  type ObjectInstance,
} from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { toContainedObject, toOwnedFromContained } from '../../items/containedConversion.js'
import { toOwnedObject, type ToOwnedObjectResult } from '../../items/toOwnedObject.js'
import { takeAllTransition } from '../../items/flagTransitions.js'
import { carryState } from '../../items/carryState.js'
import { MONEY } from '../../items/taxonomy.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  F_ISSET,
  OCONTN,
  OHIDDN,
  OPERM2,
  OPERMT,
  OTEMPP,
  PDINVI,
  PINVIS,
} from '../../world/hexFlags.js'
import { flagsHex, makeItem, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { toInventoryItemView } from '../inventoryView.js'
import { createTakeHandler } from './take.js'
import {
  ACTOR,
  ACTOR_ID,
  NOW,
  OBSERVER_ID,
  SEER_ID,
  receivedBy,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * `모두` 꺼내기 — `item:take{all:true, target?, 컨테이너}`(오라클 `get_all_obj`, command2.c:1040-1144). 대상·무게
 * 규칙 자체는 `items/allContainer.test.ts`의 `planTakeAll`이 고정하고, 여기서는 상태 변경(소지·착용은 새 문서,
 * 바닥은 제자리)·플래그 전이(D7)·저장 마킹 순서(D8)·이벤트 순서·일부 실패 안내·관찰 통지·은신 해제 시점(712 —
 * `get` 첫머리라 `모두` 분기보다 앞)을 본다.
 */

const BAG_ID = '650000000000000000000bbb'
/** 픽스처 `newObjectId`의 첫·둘째 값. */
const NEW_ID_1 = '650000000000000000000001'
const NEW_ID_2 = '650000000000000000000002'
const BAG_FLAGS = flagsHex(OCONTN)
/** OHIDDN 내용물은 `모두` 대상에서 빠지므로(1068) 전이 확인용 플래그는 OPERMT·OTEMPP만 둔다. */
const SWORD_FLAGS = flagsHex(OPERMT, OTEMPP)
const HEAVY_ERROR = {
  type: 'error',
  code: 'rule_rejected',
  message: '가지고 있는 물건이 너무 무거워 들 수가 없습니다.',
  correlationId: 'c1',
}
/** 빈 소지품의 최대 소지 무게 — 이보다 무거운 물건은 무엇이든 실패한다. */
const MAX = maxWeight(carryState({ character: makeCharacter(), inventory: [] }, NO_FLAGS).context)

function contained(name: string, overrides: Partial<ObjectInstance> = {}): ContainedObject {
  return toContainedObject(makeObjectInstance({ name, weight: 1, ...overrides }))
}

const sword = () => contained('장검', { keys: ['검'], flags: SWORD_FLAGS })
const shield = () => contained('방패')
const coin = (value = 30) => contained(`${value}냥`, { type: MONEY, value })
/**
 * 소지 컨테이너 안에서도 혼자 실패하는 무게 — 소지 무게(자루 10 + 내용물)에 이미 들어 있는데 1084가 한 번 더 더해
 * `MAX - 20`이면 넘치고, 가벼운 내용물(무게 1)은 통과한다.
 */
const anvil = () => contained('모루', { weight: MAX - 20 })

function bag(
  contains: readonly ContainedObject[] = [sword(), shield()],
  overrides: Partial<ObjectInstance> = {},
): ObjectInstance {
  return makeObjectInstance({
    _id: BAG_ID,
    name: '자루',
    keys: ['자루'],
    flags: BAG_FLAGS,
    shotsmax: 10,
    shotscur: contains.length,
    contains: [...contains],
    ...overrides,
  })
}

function floorBag(contains: ItemInstance[]): ItemInstance {
  return makeItem('i-bag', '자루', BAG_FLAGS, contains, {
    shotsmax: 10,
    shotscur: contains.length,
  })
}

const ALL: ClientCommand = { type: 'item:take', all: true, containerTarget: '자루', id: 'c1' }

function run(
  inventory: readonly ObjectInstance[] = [bag()],
  command: ClientCommand = ALL,
  options: ItemHandlerSetupOptions = {},
) {
  const h = setupItemHandler({ inventory, ...options })
  const before = h.registry.get(ACTOR_ID)
  const events = normalizeHandlerEvents(createTakeHandler(h.deps)(command, ACTOR))
  return { ...h, before, events }
}

function runFloor(contents: ItemInstance[], command: ClientCommand = ALL) {
  const h = setupItemHandler({ inventory: [] })
  const container = floorBag(contents)
  const contains = container.contains
  h.room.items.push(container)
  const before = h.registry.get(ACTOR_ID)
  const events = normalizeHandlerEvents(createTakeHandler(h.deps)(command, ACTOR))
  return { ...h, before, container, contains, events }
}

function ownedOrThrow(result: ToOwnedObjectResult): ObjectInstance {
  if (!result.ok) throw new Error('픽스처 변환 실패')
  return result.doc
}

/** 소지·착용 컨테이너에서 꺼낸 새 소유 문서 기대값 — `모두` 꺼내기 전이. */
function takenDoc(source: ContainedObject, id: string): ObjectInstance {
  return ownedOrThrow(toOwnedFromContained(source, ACTOR_ID, id, takeAllTransition))
}

function observed(itemNames: readonly string[]) {
  return {
    type: 'item:observed',
    actor: { characterId: ACTOR_ID, name: '무한도사' },
    action: 'take',
    itemNames,
    containerName: '자루',
    amount: null,
    wearflag: null,
  }
}

describe('`모두` 꺼내기 — 소지 컨테이너', () => {
  it('본인에게 item:taken → inventory:added×N(삽입 순서, 그 시점 index)을 돌려준다', () => {
    const { events } = run()

    expect(events).toEqual([
      { type: 'item:taken', items: ['장검', '방패'], containerName: '자루', gold: null },
      { type: 'inventory:added', item: toInventoryItemView(takenDoc(sword(), NEW_ID_1)), index: 1 },
      {
        type: 'inventory:added',
        item: toInventoryItemView(takenDoc(shield(), NEW_ID_2)),
        index: 0,
      },
    ])
  })

  it('새 문서를 소지품에 넣고 컨테이너는 내용물·shotscur가 줄어든 새 문서로 바꾼다(불변 갱신)', () => {
    const { registry, before } = run()

    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      takenDoc(shield(), NEW_ID_2),
      bag([], { shotscur: 0 }),
      takenDoc(sword(), NEW_ID_1),
    ])
    expect(before?.inventory).toEqual([bag()])
  })

  it('플래그는 `모두` 꺼내기 전이다 — OTEMPP 해제 후 OPERMT→OPERM2(D7)', () => {
    const { registry } = run()
    const flags = registry.get(ACTOR_ID)?.inventory.find((o) => o._id === NEW_ID_1)?.flags

    expect(flags).toBeDefined()
    const hex = flags ?? NO_FLAGS
    expect(F_ISSET(hex, OTEMPP)).toBe(false)
    expect(F_ISSET(hex, OPERMT)).toBe(false)
    expect(F_ISSET(hex, OPERM2)).toBe(true)
  })

  it('OHIDDN 내용물은 꺼내지 않고 컨테이너에 남긴다(1068)', () => {
    const hidden = contained('비검', { flags: flagsHex(OHIDDN) })
    const { events, registry } = run([bag([hidden, shield()])])

    expect(events[0]).toMatchObject({ items: ['방패'] })
    expect(registry.get(ACTOR_ID)?.inventory.at(-1)).toEqual(bag([hidden], { shotscur: 1 }))
  })

  it('OTEMPP·OPERM2(OPERMT 없음) 내용물은 OPERM2도 꺼진다(1088-1091)', () => {
    const temp = contained('횃불', { flags: flagsHex(OTEMPP, OPERM2) })
    const { registry } = run([bag([temp])])
    const flags = registry.get(ACTOR_ID)?.inventory.find((o) => o._id === NEW_ID_1)?.flags

    expect(flags).toBe(NO_FLAGS)
  })

  it('마킹 순서는 objectDirty(새 문서)×N → objectDirtyRelocating(컨테이너) 1회다(D8)', () => {
    const { marks, deps } = run()

    expect(marks).toEqual([
      ['objectDirty', NEW_ID_1],
      ['objectDirty', NEW_ID_2],
      ['objectDirtyRelocating', BAG_ID],
    ])
    expect(deps.markObjectDirtyRelocating).toHaveBeenLastCalledWith(bag([], { shotscur: 0 }))
  })

  it('관찰자는 item:observed{action:take, itemNames} 1회만 받는다(world:room 없음)', () => {
    const { sendToRoom } = run()

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed(['장검', '방패'])])
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
    expect(sendToRoom).toHaveBeenCalledTimes(1)
  })

  it('이름 필터(`모든X`)는 맞는 것만 꺼내고 나머지는 컨테이너 순서대로 남긴다', () => {
    const dagger = contained('단검', { keys: ['검'] })
    const { events, registry } = run([bag([sword(), shield(), dagger])], { ...ALL, target: '검' })

    expect(events[0]).toEqual({
      type: 'item:taken',
      items: ['장검', '단검'],
      containerName: '자루',
      gold: null,
    })
    expect(registry.get(ACTOR_ID)?.inventory.find((o) => o._id === BAG_ID)).toEqual(
      bag([shield()], { shotscur: 1 }),
    )
  })
})

describe('`모두` 꺼내기 — 금화', () => {
  it('금화가 섞이면 item:taken{items: 금화 제외, gold: 새 소지금} → inventory:added → character:stats', () => {
    const { events, registry } = run([bag([coin(30), sword(), coin(20)])])

    expect(events).toEqual([
      { type: 'item:taken', items: ['장검'], containerName: '자루', gold: 150 },
      expect.objectContaining({ type: 'inventory:added', index: 1 }),
      expect.objectContaining({ type: 'character:stats', gold: 150 }),
    ])
    expect(registry.get(ACTOR_ID)?.character.gold).toBe(150)
    expect(registry.get(ACTOR_ID)?.inventory.find((o) => o._id === BAG_ID)).toEqual(
      bag([], { shotscur: 0 }),
    )
  })

  it('마킹 순서는 objectDirty(새 문서) → character → objectDirtyRelocating(컨테이너)다', () => {
    const { marks } = run([bag([coin(30), sword()])])

    expect(marks).toEqual([
      ['objectDirty', NEW_ID_1],
      ['character', ACTOR_ID],
      ['objectDirtyRelocating', BAG_ID],
    ])
  })

  it('금화만 꺼내면 items: []·gold 숫자이고, 꺼낸 이름이 없어 관찰자 통지가 없다(1133)', () => {
    const { events, sendToRoom, marks } = run([bag([coin(30)])])

    expect(events).toEqual([
      { type: 'item:taken', items: [], containerName: '자루', gold: 130 },
      expect.objectContaining({ type: 'character:stats', gold: 130 }),
    ])
    expect(marks).toEqual([
      ['character', ACTOR_ID],
      ['objectDirtyRelocating', BAG_ID],
    ])
    expect(sendToRoom).not.toHaveBeenCalled()
  })
})

describe('`모두` 꺼내기 — 착용·바닥 컨테이너', () => {
  it('착용 컨테이너는 착용 상태를 유지한 새 문서로 바뀌고 같은 마킹이다', () => {
    const worn = bag([sword()], { equipped: true, slot: 4 })
    const { marks, registry } = run([worn])

    expect(marks).toEqual([
      ['objectDirty', NEW_ID_1],
      ['objectDirtyRelocating', BAG_ID],
    ])
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      bag([], { equipped: true, slot: 4, shotscur: 0 }),
      takenDoc(sword(), NEW_ID_1),
    ])
  })

  it('바닥 컨테이너는 room.items의 같은 객체·같은 contains 배열을 제자리에서 바꾼다', () => {
    const a = makeItem('i-a', '장검', SWORD_FLAGS, [], { keys: ['검'] })
    const b = makeItem('i-b', '방패')
    const c = makeItem('i-c', '단검', NO_FLAGS, [], { keys: ['검'] })
    const { container, contains, room, registry } = runFloor([a, b, c], { ...ALL, target: '검' })

    expect(room.items).toEqual([container])
    expect(container.contains).toBe(contains)
    expect(container.contains).toEqual([b])
    expect(container.shotscur).toBe(1)
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      ownedOrThrow(toOwnedObject(c, ACTOR_ID, NEW_ID_2, takeAllTransition)),
      ownedOrThrow(toOwnedObject(a, ACTOR_ID, NEW_ID_1, takeAllTransition)),
    ])
  })

  it('바닥 컨테이너는 새 문서·금화만 마킹하고 world:room은 본인·관찰자 모두 받지 않는다', () => {
    const money = makeItem('i-coin', '30냥', NO_FLAGS, [], { type: MONEY, value: 30 })
    const { events, marks, sendToRoom } = runFloor([makeItem('i-a', '장검'), money])

    expect(events.map((event) => event.type)).toEqual([
      'item:taken',
      'inventory:added',
      'character:stats',
    ])
    expect(marks).toEqual([
      ['objectDirty', NEW_ID_1],
      ['character', ACTOR_ID],
    ])
    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed(['장검'])])
  })

  it('변환 실패(내용물 type 15)는 로그 후 건너뛰고 그 내용물은 컨테이너에 남는다', () => {
    const broken = makeItem('i-board', '게시판', NO_FLAGS, [], { type: 15 })
    const ok = makeItem('i-a', '장검')
    const { events, container, deps } = runFloor([broken, ok])

    expect(events[0]).toEqual({
      type: 'item:taken',
      items: ['장검'],
      containerName: '자루',
      gold: null,
    })
    expect(container.contains).toEqual([broken])
    expect(container.shotscur).toBe(1)
    expect(deps.logger.error).toHaveBeenCalled()
  })

  it('변환이 모두 실패하고 금화도 없으면 internal이고 상태·마킹·전송이 없다', () => {
    const broken = makeItem('i-board', '게시판', NO_FLAGS, [], { type: 15 })
    const { events, container, registry, before, marks, sendToRoom } = runFloor([broken])

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(container.contains).toEqual([broken])
    expect(registry.get(ACTOR_ID)).toBe(before)
    expect(marks).toEqual([])
    expect(sendToRoom).not.toHaveBeenCalled()
  })
})

describe('`모두` 꺼내기 — 일부·전부 실패', () => {
  it('무게 실패가 있으면 결과 이벤트 뒤 끝에 "너무 무거워" 안내를 붙이고 실패 물건은 남긴다', () => {
    const { events, registry } = run([bag([sword(), anvil(), shield()])])

    expect(events.map((event) => event.type)).toEqual([
      'item:taken',
      'inventory:added',
      'inventory:added',
      'error',
    ])
    expect(events[0]).toMatchObject({ items: ['장검', '방패'] })
    expect(events.at(-1)).toEqual(HEAVY_ERROR)
    expect(registry.get(ACTOR_ID)?.inventory.find((o) => o._id === BAG_ID)).toEqual(
      bag([anvil()], { shotscur: 1 }),
    )
  })

  it.each<[string, readonly ObjectInstance[], ClientCommand, string]>([
    ['container-not-found', [], ALL, '그런것은 보이지 않습니다.'],
    ['not-container', [bag([sword()], { flags: NO_FLAGS })], ALL, '그것은 담는 종류가 아닙니다.'],
    ['empty(빈 컨테이너)', [bag([])], ALL, '그 안에는 아무것도 없습니다.'],
    ['empty(필터 불일치)', [bag()], { ...ALL, target: '활' }, '그 안에는 아무것도 없습니다.'],
    ['all-failed(무게)', [bag([anvil()])], ALL, HEAVY_ERROR.message],
  ])(
    '%s → rule_rejected 하나, 상태·마킹·관찰 전송 없음, 은신은 풀린다',
    (_k, inventory, command, message) => {
      const { events, registry, before, marks, sendToRoom, deps } = run(inventory, command)

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'c1' },
      ])
      expect(registry.get(ACTOR_ID)).toBe(before)
      expect(marks).toEqual([])
      expect(sendToRoom).not.toHaveBeenCalled()
      expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    },
  )

  it('바닥 컨테이너 전부 실패는 내용물을 바꾸지 않는다', () => {
    const heavy = makeItem('i-anvil', '모루', NO_FLAGS, [], { weight: MAX + 1 })
    const { events, container, contains } = runFloor([heavy])

    expect(events).toEqual([HEAVY_ERROR])
    expect(container.contains).toBe(contains)
    expect(container.contains).toEqual([heavy])
    expect(container.shotscur).toBe(1)
  })
})

describe('`모두` 꺼내기 — 은신·투명 관찰(#259)', () => {
  it('판정 전에 은신을 풀고 해제된 엔트리에 결과를 등록한다(PHIDDN이 되살아나지 않는다)', () => {
    const { registry, deps } = run([bag()], ALL, { character: { hidden: { until: NOW + 10 } } })

    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(registry.get(ACTOR_ID)?.inventory).toHaveLength(3)
  })

  const INVISIBLE = {
    actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
  }

  it('투명 행위자는 감지 못하는 관찰자에게 통지하지 않고 PDINVI 관찰자에게만 보낸다', () => {
    const { sendToRoom } = run([bag()], ALL, INVISIBLE)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(sendToRoom, SEER_ID)).toEqual([observed(['장검', '방패'])])
  })

  it('컨테이너 지목이 없으면(스키마 우회) bad_payload이고 은신을 풀지 않는다', () => {
    const { events, deps, marks } = run([bag()], { type: 'item:take', all: true, id: 'c1' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'bad_payload', correlationId: 'c1' }),
    ])
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(marks).toEqual([])
  })
})
