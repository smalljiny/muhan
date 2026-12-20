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
 * item:put 핸들러 — 판정 결과를 보고 소지품 제거·컨테이너 갱신(소지·착용은 새 문서, 바닥은 제자리)·OCNDES 소멸·
 * 저장 마킹·관찰자 통지·본인 반환을 한다(스펙 §3.2·§3.3, D5·D6·D8·D10). 게이트 순서 자체는 `items/put.test.ts`가
 * 고정한다.
 */

const SWORD_ID = '650000000000000000000aaa'
const BAG_ID = '650000000000000000000bbb'
const BAG_FLAGS = flagsHex(OCONTN)
const DEVOUR_FLAGS = flagsHex(OCONTN, OCNDES)

function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: SWORD_ID, name: '장검', keys: ['검'], ...overrides })
}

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

const BY_NAME: ClientCommand = {
  type: 'item:put',
  target: '장검',
  containerTarget: '자루',
  id: 'c1',
}

function run(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [bag(), sword()], ...options })
  const events = normalizeHandlerEvents(createPutHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

const PUT_OBSERVED = {
  type: 'item:observed',
  actor: { characterId: ACTOR_ID, name: '무한도사' },
  action: 'put',
  itemNames: ['장검'],
  containerName: '자루',
  amount: null,
  wearflag: null,
}

describe('createPutHandler — 소지 컨테이너', () => {
  it('본인에게 inventory:removed → item:put을 돌려주고 world:room은 없다', () => {
    const { events } = run(BY_NAME)

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID] },
      { type: 'item:put', items: ['장검'], containerName: '자루', destroyed: [] },
    ])
  })

  it('물건을 소지품에서 빼고 컨테이너를 내용물·shotscur가 바뀐 새 문서로 교체한다', () => {
    const h = setupItemHandler({ inventory: [bag(), sword()] })
    const before = h.registry.get(ACTOR_ID)?.inventory

    createPutHandler(h.deps)(BY_NAME, ACTOR)

    const after = h.registry.get(ACTOR_ID)?.inventory
    expect(after).toEqual([bag({ contains: [toContainedObject(sword())], shotscur: 1 })])
    expect(after).not.toBe(before)
    expect(before).toEqual([bag(), sword()])
    expect(h.room.items).toEqual([])
  })

  it('마킹 순서는 objectDirty(컨테이너) → objectDeleted(물건)다(D8)', () => {
    const { marks, deps } = run(BY_NAME)

    expect(marks).toEqual([
      ['objectDirty', BAG_ID],
      ['objectDeleted', SWORD_ID],
    ])
    expect(deps.markObjectDirty).toHaveBeenCalledWith(
      bag({ contains: [toContainedObject(sword())], shotscur: 1 }),
    )
  })

  it('관찰자는 item:observed{action:put}만 받는다(world:room 없음)', () => {
    const { sendToRoom } = run(BY_NAME)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([PUT_OBSERVED])
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('id 지목(objectId·containerObjectId)도 같은 결과다', () => {
    const { events } = run({ type: 'item:put', objectId: SWORD_ID, containerObjectId: BAG_ID })

    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID] })
  })

  it('판정 전에 은신을 풀고 해제된 엔트리에 결과를 등록한다(PHIDDN이 되살아나지 않는다)', () => {
    const { registry, deps } = run(BY_NAME, { character: { hidden: { until: NOW + 10 } } })

    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(registry.get(ACTOR_ID)?.inventory).toHaveLength(1)
  })
})

describe('createPutHandler — 착용 컨테이너', () => {
  const WORN = { inventory: [bag({ equipped: true, slot: 4 }), sword()] }

  it('소지 컨테이너와 같은 이벤트·마킹이고 컨테이너는 착용 상태를 유지한다', () => {
    const { events, marks, registry } = run(BY_NAME, WORN)

    expect(events.map((event) => event.type)).toEqual(['inventory:removed', 'item:put'])
    expect(marks).toEqual([
      ['objectDirty', BAG_ID],
      ['objectDeleted', SWORD_ID],
    ])
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      bag({ equipped: true, slot: 4, contains: [toContainedObject(sword())], shotscur: 1 }),
    ])
  })
})

describe('createPutHandler — 바닥 컨테이너', () => {
  function runFloor(object: ObjectInstance = sword()) {
    const h = setupItemHandler({ inventory: [object] })
    const container = floorBag()
    h.room.items.push(container)
    const events = normalizeHandlerEvents(createPutHandler(h.deps)(BY_NAME, ACTOR))
    return { ...h, container, events }
  }

  it('room.items의 같은 컨테이너 객체에 drop:<_id> 바닥 아이템을 붙이고 shotscur를 늘린다', () => {
    const { container, room, registry } = runFloor()

    expect(room.items).toHaveLength(1)
    expect(room.items[0]).toBe(container)
    expect(container.shotscur).toBe(1)
    expect(container.contains).toEqual([toFloorItem(sword(), `drop:${SWORD_ID}`)])
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([])
  })

  it('넣은 물건의 내용물 instanceId는 drop:<_id>:<경로>다(D6)', () => {
    const apple = toContainedObject(makeObjectInstance({ name: '사과' }))
    const { container } = runFloor(sword({ contains: [apple] }))

    expect(container.contains[0]?.instanceId).toBe(`drop:${SWORD_ID}`)
    expect(container.contains[0]?.contains[0]?.instanceId).toBe(`drop:${SWORD_ID}:0`)
  })

  it('markObjectDeleted(물건) 1회만 하고 world:room은 본인·관찰자 모두 받지 않는다', () => {
    const { events, marks, sendToRoom } = runFloor()

    expect(marks).toEqual([['objectDeleted', SWORD_ID]])
    expect(events.map((event) => event.type)).toEqual(['inventory:removed', 'item:put'])
    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([PUT_OBSERVED])
  })
})

describe('createPutHandler — OCNDES 소멸(D10)', () => {
  it('item:put{items:[], destroyed:[이름]}을 보내고 컨테이너는 그대로다', () => {
    const devour = bag({ flags: DEVOUR_FLAGS })
    const { events, registry } = run(BY_NAME, { inventory: [devour, sword()] })

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [SWORD_ID] },
      { type: 'item:put', items: [], containerName: '자루', destroyed: ['장검'] },
    ])
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([devour])
  })

  it('markObjectDeleted(물건)만 하고 컨테이너는 마킹하지 않는다', () => {
    const { marks } = run(BY_NAME, { inventory: [bag({ flags: DEVOUR_FLAGS }), sword()] })

    expect(marks).toEqual([['objectDeleted', SWORD_ID]])
  })

  it('관찰자는 사라진 물건 이름으로 item:observed{action:put}을 받는다', () => {
    const { sendToRoom } = run(BY_NAME, { inventory: [bag({ flags: DEVOUR_FLAGS }), sword()] })

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([PUT_OBSERVED])
  })

  it('바닥 OCNDES 컨테이너도 내용물·shotscur가 그대로다', () => {
    const h = setupItemHandler({ inventory: [sword()] })
    const container = floorBag({ flags: DEVOUR_FLAGS })
    h.room.items.push(container)

    const events = normalizeHandlerEvents(createPutHandler(h.deps)(BY_NAME, ACTOR))

    expect(events[1]).toMatchObject({ items: [], destroyed: ['장검'] })
    expect(container.contains).toEqual([])
    expect(container.shotscur).toBe(0)
    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([])
  })
})

describe('createPutHandler — 거부는 상태를 바꾸지 않는다', () => {
  it.each<[string, ClientCommand, readonly ObjectInstance[], string]>([
    ['container-not-found', BY_NAME, [sword()], '그런 물건은 없습니다.'],
    [
      'not-container',
      BY_NAME,
      [bag({ flags: NO_FLAGS }), sword()],
      '그것은 담을수 있는것이 아닙니다.',
    ],
    ['object-not-found', BY_NAME, [bag()], '당신은 그런것을 갖고 있지 않습니다.'],
    [
      'self',
      { ...BY_NAME, target: '자루' },
      [bag(), sword()],
      '그것을 그것 자신한테는 넣을수 없습니다.',
    ],
    ['quest', BY_NAME, [bag(), sword({ questnum: 2 })], '임무 아이템은 버리지 못합니다.'],
    [
      'event',
      BY_NAME,
      [bag(), sword({ flags: flagsHex(ONEWEV) })],
      '이벤트 아이템은 버리지 못합니다.',
    ],
    ['full', BY_NAME, [bag({ shotscur: 5 }), sword()], '자루안에 더이상 넣을 수 없습니다.'],
    [
      'nested',
      BY_NAME,
      [bag(), sword({ flags: BAG_FLAGS })],
      '담을수 있는 물건 안에 담을 수 있는 물건은 넣을 수 없습니다.',
    ],
  ])(
    '%s → rule_rejected 하나, 상태·마킹·관찰 전송 없음, 은신은 풀린다',
    (_k, command, inv, message) => {
      const h = setupItemHandler({ inventory: inv })
      const container = floorBag({ name: '상자', keys: [] })
      h.room.items.push(container)
      const before = h.registry.get(ACTOR_ID)
      const roomBefore = structuredClone(h.room.items)

      const events = normalizeHandlerEvents(createPutHandler(h.deps)(command, ACTOR))

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'c1' },
      ])
      expect(h.registry.get(ACTOR_ID)).toBe(before)
      expect(h.room.items).toEqual(roomBefore)
      expect(h.marks).toEqual([])
      expect(h.sendToRoom).not.toHaveBeenCalled()
      expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    },
  )
})

describe('createPutHandler — 투명 행위자 관찰 통지(#259)', () => {
  const INVISIBLE = {
    actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
  }

  it('감지 못하는 관찰자는 아무것도 받지 않는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([])
  })

  it('PDINVI 관찰자는 item:observed를 받는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, SEER_ID)).toEqual([PUT_OBSERVED])
  })
})

describe('createPutHandler — 지목·조립 방어선', () => {
  it.each<[string, ClientCommand]>([
    ['all', { type: 'item:put', all: true, containerTarget: '자루', id: 'c1' }],
    [
      'all+이름 필터',
      { type: 'item:put', all: true, target: '장', containerTarget: '자루', id: 'c1' },
    ],
  ])(
    '%s는 `모두` 넣기로 처리돼 inventory:removed·item:put을 돌려주고 은신을 푼다',
    (_label, command) => {
      const h = setupItemHandler({ inventory: [bag(), sword()] })

      const events = normalizeHandlerEvents(createPutHandler(h.deps)(command, ACTOR))

      expect(events).toEqual([
        { type: 'inventory:removed', ids: [SWORD_ID] },
        { type: 'item:put', items: ['장검'], containerName: '자루', destroyed: [] },
      ])
      expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    },
  )

  it.each<[string, ClientCommand]>([
    ['물건 지목 없음', { type: 'item:put', containerTarget: '자루', id: 'c1' }],
    ['컨테이너 지목 없음', { type: 'item:put', target: '장검', id: 'c1' }],
    [
      '컨테이너 지목 둘',
      {
        type: 'item:put',
        target: '장검',
        containerTarget: '자루',
        containerObjectId: BAG_ID,
        id: 'c1',
      },
    ],
  ])('%s(스키마 우회)는 bad_payload이고 은신을 풀지 않는다', (_label, command) => {
    const { events, deps, marks } = run(command)

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'bad_payload', correlationId: 'c1' }),
    ])
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(marks).toEqual([])
  })

  it('라이브 미등록 행위자는 internal이다', () => {
    const { events } = run(BY_NAME, { registered: false })

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
  })

  it('방이 해석되지 않으면 internal이다', () => {
    const h = setupItemHandler({ inventory: [bag(), sword()] })
    const handler = createPutHandler({ ...h.deps, resolveRoom: () => undefined })

    const events = normalizeHandlerEvents(handler(BY_NAME, ACTOR))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(h.marks).toEqual([])
  })

  it('item:put이 아닌 명령은 처리하지 않는다', () => {
    const h = setupItemHandler()

    expect(createPutHandler(h.deps)({ type: 'debug:echo', text: 'x' }, ACTOR)).toBeUndefined()
  })
})

describe('createPutHandler — 새 컨테이너 문서 검증은 상태 변경 전이다', () => {
  it('넣은 결과가 저장 스키마 밖이면(type 15 물건) internal이고 소지품·마킹·관찰 전송이 그대로다', () => {
    const h = setupItemHandler({ inventory: [bag(), sword({ type: 15 })] })
    const before = h.registry.get(ACTOR_ID)

    const events = normalizeHandlerEvents(createPutHandler(h.deps)(BY_NAME, ACTOR))

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c1' }),
    ])
    expect(h.registry.get(ACTOR_ID)).toBe(before)
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.deps.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('createPutHandler — 이름 순서 삽입(D9)', () => {
  const helm = toContainedObject(makeObjectInstance({ name: '투구' }))
  const mask = toContainedObject(makeObjectInstance({ name: '가면' }))

  it('소지 컨테이너: 더 큰 첫 내용물 앞에 넣는다(정렬되지 않은 목록 그대로)', () => {
    const h = setupItemHandler({
      inventory: [bag({ contains: [helm, mask], shotscur: 2 }), sword()],
    })

    createPutHandler(h.deps)(BY_NAME, ACTOR)

    const container = h.registry.get(ACTOR_ID)?.inventory[0]
    expect(container?.contains).toEqual([toContainedObject(sword()), helm, mask])
    expect(container?.shotscur).toBe(3)
  })

  it('바닥 컨테이너: 같은 컨테이너 객체의 contains 순서 자리에 제자리로 넣는다', () => {
    const h = setupItemHandler({ inventory: [sword()] })
    const floorHelm = makeItem('i-helm', '투구')
    const floorMask = makeItem('i-mask', '가면')
    const container = floorBag({ contains: [floorHelm, floorMask], shotscur: 2 })
    h.room.items.push(container)

    createPutHandler(h.deps)(BY_NAME, ACTOR)

    expect(h.room.items[0]).toBe(container)
    expect(container.contains.map((item) => item.instanceId)).toEqual([
      `drop:${SWORD_ID}`,
      'i-helm',
      'i-mask',
    ])
    expect(container.shotscur).toBe(3)
  })

  it('넣은 뒤 꺼내기 서수는 새 순서를 따른다(같은 이름은 adjustment 오름차순)', () => {
    const sharp = toContainedObject(sword({ _id: '650000000000000000000ccc', adjustment: 3 }))
    const h = setupItemHandler({ inventory: [bag({ contains: [sharp], shotscur: 1 }), sword()] })
    createPutHandler(h.deps)(BY_NAME, ACTOR)

    // 새로 넣은 장검(+0)이 1번, 원래 있던 장검(+3)이 2번이다.
    const take: ClientCommand = {
      type: 'item:take',
      target: '장검',
      ordinal: 2,
      containerTarget: '자루',
      id: 'c2',
    }
    createTakeHandler(h.deps)(take, ACTOR)

    const inventory = h.registry.get(ACTOR_ID)?.inventory ?? []
    const container = inventory.find((doc) => doc._id === BAG_ID)
    expect(container?.contains).toEqual([toContainedObject(sword())])
    expect(inventory.find((doc) => doc._id !== BAG_ID)).toMatchObject({
      name: '장검',
      adjustment: 3,
    })
  })
})
