import { describe, it, expect } from 'vitest'
import type { ClientCommand, ItemInstance, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ONEWEV } from '../../items/flags.js'
import { toContainedObject } from '../../items/containedConversion.js'
import { toFloorItem } from '../../items/toFloorItem.js'
import { OCNDES, OCONTN, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, makeItem, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { createPutHandler } from './put.js'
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
 * `모두` 넣기 — `item:put{all:true, target?, 컨테이너}`(오라클 `drop_all_obj`, command2.c:1584-1683). 대상 규칙
 * 자체는 `items/allContainer.test.ts`의 `planPutAll`이 고정하고, 여기서는 상태 변경(소지·착용은 새 문서, 바닥은
 * 제자리)·저장 마킹 순서(D8)·OCNDES 소멸 통지(D10)·일부 실패 안내·은신 해제 시점(1278 — `모두` 분기보다 앞)을 본다.
 */

const SWORD_ID = '650000000000000000000aaa'
const SHIELD_ID = '650000000000000000000bbb'
const POUCH_ID = '650000000000000000000ccc'
const BOUND_ID = '650000000000000000000ddd'
const BAG_ID = '650000000000000000000eee'
const BAG_FLAGS = flagsHex(OCONTN)
const DEVOUR_FLAGS = flagsHex(OCONTN, OCNDES)

const sword = makeObjectInstance({ _id: SWORD_ID, name: '장검', keys: ['검'] })
const shield = makeObjectInstance({ _id: SHIELD_ID, name: '방패' })
const pouch = makeObjectInstance({ _id: POUCH_ID, name: '주머니', flags: BAG_FLAGS })
const bound = makeObjectInstance({ _id: BOUND_ID, name: '귀속검', flags: flagsHex(ONEWEV) })

function bag(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: BAG_ID,
    name: '자루',
    keys: ['자루'],
    flags: BAG_FLAGS,
    shotsmax: 5,
    ...overrides,
  })
}

function floorBag(overrides: Partial<ItemInstance> = {}): ItemInstance {
  return makeItem('i-bag', '자루', BAG_FLAGS, [], { shotsmax: 5, ...overrides })
}

const ALL: ClientCommand = { type: 'item:put', all: true, containerTarget: '자루', id: 'c1' }
const FULL_ERROR = {
  type: 'error',
  code: 'rule_rejected',
  message: '자루안에 더이상 물건을 넣을 수 없습니다.',
  correlationId: 'c1',
}

function run(
  inventory: readonly ObjectInstance[],
  command: ClientCommand = ALL,
  options: ItemHandlerSetupOptions = {},
) {
  const h = setupItemHandler({ inventory, ...options })
  const before = h.registry.get(ACTOR_ID)
  const events = normalizeHandlerEvents(createPutHandler(h.deps)(command, ACTOR))
  return { ...h, before, events }
}

function observed(itemNames: readonly string[]) {
  return {
    type: 'item:observed',
    actor: { characterId: ACTOR_ID, name: '무한도사' },
    action: 'put',
    itemNames,
    containerName: '자루',
    amount: null,
    wearflag: null,
  }
}

describe('handlePutAll — 소지 컨테이너', () => {
  it('본인에게 inventory:removed{ids} → item:put을 돌려준다(제거 델타·결과 각 1회)', () => {
    const { events } = run([bag(), sword, bound, shield])

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID, SHIELD_ID] },
      { type: 'item:put', items: ['장검', '방패'], containerName: '자루', destroyed: [] },
    ])
  })

  it('넣은 물건을 빼고 컨테이너를 내용물·shotscur가 바뀐 새 문서로 교체한다(입력 불변)', () => {
    const container = bag()
    const { registry, before } = run([container, sword, bound, shield])

    const after = registry.get(ACTOR_ID)?.inventory
    // 넣은 순서대로 하나씩 이름 순서 자리에 넣는다 — '방패' < '장검'(D9).
    expect(after).toEqual([
      bag({ contains: [toContainedObject(shield), toContainedObject(sword)], shotscur: 2 }),
      bound,
    ])
    expect(after).not.toBe(before?.inventory)
    expect(before?.inventory).toEqual([bag(), sword, bound, shield])
    expect(container).toEqual(bag())
  })

  it('마킹은 objectDirty(컨테이너) 1회 → objectDeleted×N(소지품 순서)다(D8)', () => {
    const { marks, deps } = run([bag(), sword, shield])

    expect(marks).toEqual([
      ['objectDirty', BAG_ID],
      ['objectDeleted', SWORD_ID],
      ['objectDeleted', SHIELD_ID],
    ])
    expect(deps.markObjectDirty).toHaveBeenCalledTimes(1)
  })

  it('관찰자는 들어간 이름으로 item:observed 1회만 받는다(world:room 없음)', () => {
    const { sendToRoom, events } = run([bag(), sword, shield])

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed(['장검', '방패'])])
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
    expect(events.some((event) => event.type === 'world:room')).toBe(false)
  })

  it('이름 필터(`모든X`)는 맞는 소지품만 넣는다', () => {
    const { events } = run([bag(), sword, shield], { ...ALL, target: '검' })

    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID] })
  })

  it('착용 컨테이너도 같은 이벤트·마킹이고 착용 상태를 유지한다', () => {
    const { registry, marks } = run([bag({ equipped: true, slot: 4 }), sword])

    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      bag({ equipped: true, slot: 4, contains: [toContainedObject(sword)], shotscur: 1 }),
    ])
    expect(marks).toEqual([
      ['objectDirty', BAG_ID],
      ['objectDeleted', SWORD_ID],
    ])
  })
})

describe('handlePutAll — 일부 실패 안내(OCONTN·용량)', () => {
  it('실패가 있으면 결과 뒤에 "%I안에 더이상 물건을 넣을 수 없습니다."를 덧붙인다', () => {
    const { events, registry } = run([bag({ shotscur: 4 }), sword, pouch, shield])

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID] },
      { type: 'item:put', items: ['장검'], containerName: '자루', destroyed: [] },
      FULL_ERROR,
    ])
    expect(registry.get(ACTOR_ID)?.inventory.map((object) => object._id)).toEqual([
      BAG_ID,
      POUCH_ID,
      SHIELD_ID,
    ])
  })

  it('전부 실패면 error 하나·상태·마킹·관찰 전송 불변, 은신은 풀린다', () => {
    const { events, registry, before, marks, sendToRoom, deps } = run(
      [bag({ shotscur: 5 }), sword],
      ALL,
      { character: { hidden: { until: NOW + 10 } } },
    )

    expect(events).toEqual([FULL_ERROR])
    expect(registry.get(ACTOR_ID)?.inventory).toBe(before?.inventory)
    expect(marks).toEqual([])
    expect(sendToRoom).not.toHaveBeenCalled()
    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
  })
})

describe('handlePutAll — 거부(전체)', () => {
  it.each<[string, readonly ObjectInstance[], string]>([
    ['container-not-found', [sword], '그런 물건은 없습니다.'],
    ['not-container', [bag({ flags: NO_FLAGS }), sword], '그것은 담을수 있는것이 아닙니다.'],
    ['empty(대상 없음)', [bag()], '당신은 그것 안에 넣을 물건을 아무것도 갖고 있지 않습니다.'],
    [
      'empty(건너뜀뿐)',
      [bag(), bound],
      '당신은 그것 안에 넣을 물건을 아무것도 갖고 있지 않습니다.',
    ],
  ])('%s → rule_rejected 하나, 상태·마킹 불변, 은신은 풀린다', (_k, inventory, message) => {
    const { events, registry, before, marks, sendToRoom, deps } = run(inventory)

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'c1' }])
    expect(registry.get(ACTOR_ID)?.inventory).toBe(before?.inventory)
    expect(marks).toEqual([])
    expect(sendToRoom).not.toHaveBeenCalled()
    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
  })
})

describe('handlePutAll — 바닥 컨테이너', () => {
  function runFloor(inventory: readonly ObjectInstance[], container = floorBag()) {
    const h = setupItemHandler({ inventory })
    h.room.items.push(container)
    const events = normalizeHandlerEvents(createPutHandler(h.deps)(ALL, ACTOR))
    return { ...h, container, events }
  }

  it('room.items의 같은 컨테이너에 drop:<_id> 바닥 아이템을 하나씩 이름 순서 자리에 넣고 shotscur를 늘린다', () => {
    const { container, room, registry } = runFloor([sword, shield])

    expect(room.items).toHaveLength(1)
    expect(room.items[0]).toBe(container)
    expect(container.contains).toEqual([
      toFloorItem(shield, `drop:${SHIELD_ID}`),
      toFloorItem(sword, `drop:${SWORD_ID}`),
    ])
    expect(container.shotscur).toBe(2)
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([])
  })

  it('markObjectDeleted×N만 하고 world:room은 본인·관찰자 모두 받지 않는다', () => {
    const { events, marks, sendToRoom } = runFloor([sword, shield])

    expect(marks).toEqual([
      ['objectDeleted', SWORD_ID],
      ['objectDeleted', SHIELD_ID],
    ])
    expect(events.map((event) => event.type)).toEqual(['inventory:removed', 'item:put'])
    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed(['장검', '방패'])])
  })

  it('용량을 넘는 물건은 남기고 실패 안내를 덧붙인다', () => {
    const { container, events } = runFloor([sword, shield], floorBag({ shotsmax: 1 }))

    expect(container.contains).toHaveLength(1)
    expect(container.shotscur).toBe(1)
    expect(events.at(-1)).toEqual(FULL_ERROR)
  })
})

describe('handlePutAll — OCNDES 소멸(D10)', () => {
  it('전부 소멸이면 결과 이벤트 item:put{items:[], destroyed}를 보내고 관찰자에게는 보내지 않는다', () => {
    const devour = bag({ flags: DEVOUR_FLAGS })
    const { events, registry, sendToRoom } = run([devour, sword, shield])

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID, SHIELD_ID] },
      { type: 'item:put', items: [], containerName: '자루', destroyed: ['장검', '방패'] },
    ])
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([devour])
    expect(sendToRoom).not.toHaveBeenCalled()
  })

  it('컨테이너는 마킹하지 않고 markObjectDeleted×N만 한다', () => {
    const { marks } = run([bag({ flags: DEVOUR_FLAGS }), sword, shield])

    expect(marks).toEqual([
      ['objectDeleted', SWORD_ID],
      ['objectDeleted', SHIELD_ID],
    ])
  })

  it('OCONTN 실패가 섞이면 소멸 결과 뒤에 실패 안내를 덧붙인다', () => {
    const { events } = run([bag({ flags: DEVOUR_FLAGS }), pouch, sword])

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID] },
      { type: 'item:put', items: [], containerName: '자루', destroyed: ['장검'] },
      FULL_ERROR,
    ])
  })

  it('바닥 OCNDES 컨테이너는 내용물·shotscur가 그대로다', () => {
    const h = setupItemHandler({ inventory: [sword] })
    const container = floorBag({ flags: DEVOUR_FLAGS })
    h.room.items.push(container)

    normalizeHandlerEvents(createPutHandler(h.deps)(ALL, ACTOR))

    expect(container.contains).toEqual([])
    expect(container.shotscur).toBe(0)
    expect(h.marks).toEqual([['objectDeleted', SWORD_ID]])
  })
})

describe('handlePutAll — 은신·투명', () => {
  it('판정 전에 은신을 풀고 해제된 엔트리에 결과를 등록한다(PHIDDN이 되살아나지 않는다)', () => {
    const { registry, deps } = run([bag(), sword], ALL, {
      character: { hidden: { until: NOW + 10 } },
    })

    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(registry.get(ACTOR_ID)?.inventory).toHaveLength(1)
  })

  it('투명 행위자는 감지 못하는 관찰자에게 통지하지 않고 PDINVI 관찰자에게만 보낸다', () => {
    const { sendToRoom } = run([bag(), sword], ALL, {
      actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
    })

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(sendToRoom, SEER_ID)).toEqual([observed(['장검'])])
  })

  it('컨테이너 지목이 없으면(스키마 우회) bad_payload이고 은신을 풀지 않는다', () => {
    const { events, deps } = run([bag(), sword], { type: 'item:put', all: true, id: 'c1' })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'bad_payload', correlationId: 'c1' }),
    ])
    expect(deps.releaseStealth).not.toHaveBeenCalled()
  })
})

describe('`모두` 넣기 — 새 컨테이너 문서 검증은 상태 변경 전이다', () => {
  it('넣은 결과가 저장 스키마 밖이면(type 15 물건) internal이고 소지품·마킹·관찰 전송이 그대로다', () => {
    const broken = makeObjectInstance({ _id: SWORD_ID, name: '장검', type: 15 })
    const { events, registry, before, marks, sendToRoom, deps } = run([bag(), broken, shield])

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c1' }),
    ])
    expect(registry.get(ACTOR_ID)).toBe(before)
    expect(marks).toEqual([])
    expect(sendToRoom).not.toHaveBeenCalled()
    expect(deps.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('handlePutAll — 이름 순서 삽입(D9)', () => {
  const helm = toContainedObject(makeObjectInstance({ name: '투구' }))
  const mask = toContainedObject(makeObjectInstance({ name: '가면' }))

  it('소지 컨테이너: 넣은 물건을 소지품 순서대로 하나씩 순서 자리에 넣는다', () => {
    const { registry } = run([bag({ contains: [helm, mask], shotscur: 2 }), sword, shield])

    const container = registry.get(ACTOR_ID)?.inventory[0]
    // 장검 → 투구 앞, 방패 → 장검 앞. 가면은 정렬되지 않은 채 끝에 남는다.
    expect(container?.contains).toEqual([
      toContainedObject(shield),
      toContainedObject(sword),
      helm,
      mask,
    ])
    expect(container?.shotscur).toBe(4)
  })

  it('바닥 컨테이너: 같은 컨테이너 객체의 contains에 하나씩 순서 자리로 넣는다', () => {
    const h = setupItemHandler({ inventory: [sword, shield] })
    const container = floorBag({
      contains: [makeItem('i-helm', '투구'), makeItem('i-mask', '가면')],
      shotscur: 2,
    })
    h.room.items.push(container)

    createPutHandler(h.deps)(ALL, ACTOR)

    expect(container.contains.map((item) => item.instanceId)).toEqual([
      `drop:${SHIELD_ID}`,
      `drop:${SWORD_ID}`,
      'i-helm',
      'i-mask',
    ])
    expect(container.shotscur).toBe(4)
  })
})
