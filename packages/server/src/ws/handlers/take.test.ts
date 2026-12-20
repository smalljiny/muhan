import { describe, it, expect } from 'vitest'
import type { ClientCommand, ContainedObject, ItemInstance, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { toContainedObject, toOwnedFromContained } from '../../items/containedConversion.js'
import { toOwnedObject, type ToOwnedObjectResult } from '../../items/toOwnedObject.js'
import { takeSingleTransition } from '../../items/flagTransitions.js'
import { MONEY } from '../../items/taxonomy.js'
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
 * item:take 핸들러 — 판정 결과를 보고 내용물을 소유 문서(금화면 소지금)로 옮기고 컨테이너(소지·착용은 새 문서,
 * 바닥은 제자리)를 갱신·마킹·통지한다(스펙 §3.2·§3.3, D7·D8). 게이트 순서 자체는 `items/take.test.ts`가 고정한다.
 */

const BAG_ID = '650000000000000000000bbb'
/** 픽스처 `newObjectId`의 첫 값. */
const NEW_ID = '650000000000000000000001'
const BAG_FLAGS = flagsHex(OCONTN)
const SWORD_FLAGS = flagsHex(OPERMT, OTEMPP, OHIDDN)

function swordContained(overrides: Partial<ObjectInstance> = {}): ContainedObject {
  return toContainedObject(
    makeObjectInstance({ name: '장검', keys: ['검'], flags: SWORD_FLAGS, ...overrides }),
  )
}

function coinContained(value = 30): ContainedObject {
  return toContainedObject(makeObjectInstance({ name: '30냥', type: MONEY, value, weight: 1 }))
}

function bag(
  contains: readonly ContainedObject[] = [swordContained()],
  overrides: Partial<ObjectInstance> = {},
): ObjectInstance {
  return makeObjectInstance({
    _id: BAG_ID,
    name: '자루',
    keys: ['자루'],
    flags: BAG_FLAGS,
    shotsmax: 5,
    shotscur: contains.length,
    contains: [...contains],
    ...overrides,
  })
}

function floorBag(contains: ItemInstance[]): ItemInstance {
  return makeItem('i-bag', '자루', BAG_FLAGS, contains, {
    shotsmax: 5,
    shotscur: contains.length,
  })
}

const BY_NAME: ClientCommand = {
  type: 'item:take',
  target: '장검',
  containerTarget: '자루',
  id: 'c1',
}
const COIN: ClientCommand = { ...BY_NAME, target: '30냥' }

function run(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [bag()], ...options })
  const events = normalizeHandlerEvents(createTakeHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

function runFloor(content: ItemInstance, command: ClientCommand = BY_NAME) {
  const h = setupItemHandler({ inventory: [] })
  const container = floorBag([content])
  h.room.items.push(container)
  const events = normalizeHandlerEvents(createTakeHandler(h.deps)(command, ACTOR))
  return { ...h, container, events }
}

/** 소지·착용 컨테이너에서 꺼낸 새 소유 문서 기대값 — 단일 꺼내기 전이(OPERMT→OPERM2, OTEMPP·OHIDDN 유지). */
function takenDoc(): ObjectInstance {
  return ownedOrThrow(
    toOwnedFromContained(swordContained(), ACTOR_ID, NEW_ID, takeSingleTransition),
  )
}

function ownedOrThrow(result: ToOwnedObjectResult): ObjectInstance {
  if (!result.ok) throw new Error('픽스처 변환 실패')
  return result.doc
}

function observed(itemName: string) {
  return {
    type: 'item:observed',
    actor: { characterId: ACTOR_ID, name: '무한도사' },
    action: 'take',
    itemNames: [itemName],
    containerName: '자루',
    amount: null,
    wearflag: null,
  }
}

describe('createTakeHandler — 소지 컨테이너 일반 물건', () => {
  it('본인에게 item:taken → inventory:added를 돌려주고 world:room은 없다', () => {
    const { events } = run(BY_NAME)

    expect(events).toEqual([
      { type: 'item:taken', items: ['장검'], containerName: '자루', gold: null },
      { type: 'inventory:added', item: toInventoryItemView(takenDoc()), index: 1 },
    ])
  })

  it('inventory:added.index는 삽입 뒤 라이브 인벤에서 새 문서의 위치다(이름 순서 중간 삽입)', () => {
    // 이름 순서(자루 < 장검 < 책)로 사이에 든다. _id 순서였다면 맨 앞(0)이다.
    const book = makeObjectInstance({ _id: '000000000000000000000fff', name: '책' })
    const { events, registry } = run(BY_NAME, { inventory: [bag(), book] })

    const added = events[1]
    if (added?.type !== 'inventory:added') throw new Error('inventory:added가 아니다')
    expect(added.index).toBe(1)
    expect(registry.get(ACTOR_ID)?.inventory[added.index]?._id).toBe(NEW_ID)
  })

  it('새 문서(_id=newObjectId)를 소지품에 넣고 컨테이너는 내용물·shotscur가 줄어든 새 문서로 바꾼다', () => {
    const h = setupItemHandler({ inventory: [bag()] })
    const before = h.registry.get(ACTOR_ID)?.inventory

    createTakeHandler(h.deps)(BY_NAME, ACTOR)

    expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([bag([], { shotscur: 0 }), takenDoc()])
    expect(before).toEqual([bag()])
  })

  it('플래그는 단일 꺼내기 전이다 — OPERMT→OPERM2, OTEMPP·OHIDDN 유지(D7)', () => {
    const { registry } = run(BY_NAME)
    const doc = registry.get(ACTOR_ID)?.inventory.find((o) => o._id === NEW_ID)

    expect(doc).toBeDefined()
    const flags = doc?.flags ?? NO_FLAGS
    expect(F_ISSET(flags, OPERMT)).toBe(false)
    expect(F_ISSET(flags, OPERM2)).toBe(true)
    expect(F_ISSET(flags, OTEMPP)).toBe(true)
    expect(F_ISSET(flags, OHIDDN)).toBe(true)
  })

  it('마킹 순서는 objectDirty(새 문서) → objectDirtyRelocating(컨테이너)다(D8)', () => {
    const { marks, deps } = run(BY_NAME)

    expect(marks).toEqual([
      ['objectDirty', NEW_ID],
      ['objectDirtyRelocating', BAG_ID],
    ])
    expect(deps.markObjectDirtyRelocating).toHaveBeenLastCalledWith(bag([], { shotscur: 0 }))
  })

  it('관찰자는 item:observed{action:take}만 받는다(world:room 없음)', () => {
    const { sendToRoom } = run(BY_NAME)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed('장검')])
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('id 지목(containerObjectId)도 같은 결과다', () => {
    const { events } = run({ type: 'item:take', target: '검', containerObjectId: BAG_ID })

    expect(events[0]).toEqual({
      type: 'item:taken',
      items: ['장검'],
      containerName: '자루',
      gold: null,
    })
  })

  it('판정 전에 은신을 풀고 해제된 엔트리에 결과를 등록한다(PHIDDN이 되살아나지 않는다)', () => {
    const { registry, deps } = run(BY_NAME, { character: { hidden: { until: NOW + 10 } } })

    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(registry.get(ACTOR_ID)?.inventory).toHaveLength(2)
  })
})

describe('createTakeHandler — 착용 컨테이너', () => {
  it('소지 컨테이너와 같은 이벤트·마킹이고 컨테이너는 착용 상태를 유지한다', () => {
    const worn = { inventory: [bag([swordContained()], { equipped: true, slot: 4 })] }
    const { events, marks, registry } = run(BY_NAME, worn)

    expect(events.map((event) => event.type)).toEqual(['item:taken', 'inventory:added'])
    expect(marks).toEqual([
      ['objectDirty', NEW_ID],
      ['objectDirtyRelocating', BAG_ID],
    ])
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      bag([], { equipped: true, slot: 4, shotscur: 0 }),
      takenDoc(),
    ])
  })
})

describe('createTakeHandler — 바닥 컨테이너', () => {
  const swordItem = () => makeItem('i-sword', '장검', SWORD_FLAGS, [], { keys: ['검'] })

  it('room.items의 같은 컨테이너 객체에서 내용물을 빼고 shotscur를 줄인다', () => {
    const content = swordItem()
    const { container, room, registry } = runFloor(content)

    expect(room.items).toEqual([container])
    expect(container.contains).toEqual([])
    expect(container.shotscur).toBe(0)
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      ownedOrThrow(toOwnedObject(content, ACTOR_ID, NEW_ID, takeSingleTransition)),
    ])
  })

  it('markObjectDirty(새 문서) 1회만 하고 world:room은 본인·관찰자 모두 받지 않는다', () => {
    const { events, marks, sendToRoom } = runFloor(swordItem())

    expect(marks).toEqual([['objectDirty', NEW_ID]])
    expect(events.map((event) => event.type)).toEqual(['item:taken', 'inventory:added'])
    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed('장검')])
  })

  it('변환 실패(내용물 type 15)는 internal이고 상태·마킹·전송이 없다', () => {
    const broken = makeItem('i-board', '장검', NO_FLAGS, [], { type: 15 })
    const { events, container, registry, marks, sendToRoom, deps } = runFloor(broken)

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(container.contains).toEqual([broken])
    expect(container.shotscur).toBe(1)
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([])
    expect(marks).toEqual([])
    expect(sendToRoom).not.toHaveBeenCalled()
    expect(deps.logger.error).toHaveBeenCalled()
  })
})

describe('createTakeHandler — 금화', () => {
  it('소지 컨테이너: item:taken{gold} → character:stats, 소지금 가산·내용물 제거', () => {
    const { events, registry } = run(COIN, { inventory: [bag([coinContained()])] })

    expect(events).toEqual([
      { type: 'item:taken', items: ['30냥'], containerName: '자루', gold: 130 },
      expect.objectContaining({ type: 'character:stats', gold: 130 }),
    ])
    expect(registry.get(ACTOR_ID)?.character.gold).toBe(130)
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([bag([], { shotscur: 0 })])
  })

  it('소지 컨테이너 마킹 순서는 character → objectDirtyRelocating(컨테이너)다', () => {
    const { marks } = run(COIN, { inventory: [bag([coinContained()])] })

    expect(marks).toEqual([
      ['character', ACTOR_ID],
      ['objectDirtyRelocating', BAG_ID],
    ])
  })

  it('바닥 컨테이너: 제자리에서 빼고 character만 마킹한다', () => {
    const money = makeItem('i-coin', '30냥', NO_FLAGS, [], { type: MONEY, value: 30 })
    const { events, container, marks, sendToRoom } = runFloor(money, COIN)

    expect(events.map((event) => event.type)).toEqual(['item:taken', 'character:stats'])
    expect(container.contains).toEqual([])
    expect(container.shotscur).toBe(0)
    expect(marks).toEqual([['character', ACTOR_ID]])
    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed('30냥')])
  })
})

describe('createTakeHandler — 거부는 상태를 바꾸지 않는다', () => {
  const heavy = swordContained({ weight: 10 })
  it.each<[string, ClientCommand, readonly ObjectInstance[], number, string]>([
    ['container-not-found', BY_NAME, [], 100, '그런것은 보이지 않습니다.'],
    [
      'not-container',
      BY_NAME,
      [bag([swordContained()], { flags: NO_FLAGS })],
      100,
      '그것은 담는 종류가 아닙니다.',
    ],
    ['object-not-found', BY_NAME, [bag([])], 100, '그 안에 그런것은 없어요.'],
    [
      'overflow',
      COIN,
      [bag([coinContained()])],
      Number.MAX_SAFE_INTEGER - 1,
      '당신은 더이상 가질 수 없습니다.',
    ],
    [
      'too-heavy(개수)',
      BY_NAME,
      [bag([heavy], { shotscur: 151 })],
      100,
      '당신은 더이상 가질 수 없습니다.',
    ],
  ])(
    '%s → rule_rejected 하나, 상태·마킹·관찰 전송 없음, 은신은 풀린다',
    (_k, command, inventory, gold, message) => {
      const h = setupItemHandler({ inventory, character: { gold } })
      const before = h.registry.get(ACTOR_ID)

      const events = normalizeHandlerEvents(createTakeHandler(h.deps)(command, ACTOR))

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'c1' },
      ])
      expect(h.registry.get(ACTOR_ID)).toBe(before)
      expect(h.marks).toEqual([])
      expect(h.sendToRoom).not.toHaveBeenCalled()
      expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    },
  )

  it('바닥 컨테이너 too-heavy(무게)는 바닥 컨테이너 내용물을 바꾸지 않는다', () => {
    const anvil = makeItem('i-anvil', '장검', NO_FLAGS, [], { weight: 100000 })
    const { events, container } = runFloor(anvil)

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 더이상 가질 수 없습니다.',
        correlationId: 'c1',
      },
    ])
    expect(container.contains).toEqual([anvil])
    expect(container.shotscur).toBe(1)
  })
})

describe('createTakeHandler — 투명 행위자 관찰 통지(#259)', () => {
  const INVISIBLE = {
    actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
  }

  it('감지 못하는 관찰자는 아무것도 받지 않는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([])
  })

  it('PDINVI 관찰자는 item:observed를 받는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, SEER_ID)).toEqual([observed('장검')])
  })
})

describe('createTakeHandler — 지목·조립 방어선', () => {
  it.each<[string, ClientCommand]>([
    ['all', { type: 'item:take', all: true, containerTarget: '자루', id: 'c1' }],
    [
      'all+이름 필터',
      { type: 'item:take', all: true, target: '장', containerTarget: '자루', id: 'c1' },
    ],
  ])('%s는 `모두` 꺼내기로 처리해 item:taken을 돌려주고 은신을 푼다', (_label, command) => {
    // OHIDDN 내용물은 `모두` 대상에서 빠지므로(1068) 숨김 없는 내용물로 본다.
    const h = setupItemHandler({ inventory: [bag([swordContained({ flags: NO_FLAGS })])] })

    const events = normalizeHandlerEvents(createTakeHandler(h.deps)(command, ACTOR))

    expect(events[0]).toEqual({
      type: 'item:taken',
      items: ['장검'],
      containerName: '자루',
      gold: null,
    })
    expect(events.map((event) => event.type)).toEqual(['item:taken', 'inventory:added'])
    expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
  })

  it.each<[string, ClientCommand]>([
    ['물건 지목 없음', { type: 'item:take', containerTarget: '자루', id: 'c1' }],
    ['서수만', { type: 'item:take', ordinal: 2, containerTarget: '자루', id: 'c1' }],
    ['컨테이너 지목 없음', { type: 'item:take', target: '장검', id: 'c1' }],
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
    const h = setupItemHandler({ inventory: [bag()] })
    const handler = createTakeHandler({ ...h.deps, resolveRoom: () => undefined })

    const events = normalizeHandlerEvents(handler(BY_NAME, ACTOR))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(h.marks).toEqual([])
  })

  it('item:take가 아닌 명령은 처리하지 않는다', () => {
    const h = setupItemHandler()

    expect(createTakeHandler(h.deps)({ type: 'debug:echo', text: 'x' }, ACTOR)).toBeUndefined()
  })
})
