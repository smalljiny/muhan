import { describe, it, expect } from 'vitest'
import type { ClientCommand, ContainedObject, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ONEWEV } from '../../items/flags.js'
import { toFloorItem } from '../../items/toFloorItem.js'
import { PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, roomFlags } from '../../world/roomFixtures.testutil.js'
import { RDUMPR } from '../../world/roomFlags.js'
import { normalizeHandlerEvents } from '../router.js'
import { createDropHandler } from './drop.js'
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
 * item:drop 핸들러 — 판정 결과를 보고 소지품 제거·바닥 추가(또는 제물)·저장 마킹·관찰자 통지·본인 반환을 한다
 * (스펙 §3.2·§3.3, D8·D9·D12). 게이트 순서 자체는 `items/drop.test.ts`가 고정한다.
 */

const SWORD_ID = '650000000000000000000aaa'

function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: SWORD_ID, name: '장검', keys: ['검'], ...overrides })
}

function content(overrides: Partial<ContainedObject> = {}): ContainedObject {
  const { contains, ...rest } = sword()
  const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = rest
  void [_id, owner, slot, equipped, schemaVersion, objnum]
  return { ...props, contains: [...contains], name: '사과', ...overrides }
}

const BY_NAME: ClientCommand = { type: 'item:drop', target: '장검', id: 'c1' }

function run(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [sword()], ...options })
  const events = normalizeHandlerEvents(createDropHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

describe('createDropHandler — 일반 방 버리기', () => {
  it('본인에게 inventory:removed → item:dropped → world:room을 돌려준다', () => {
    const { events, room } = run(BY_NAME)

    expect(events.map((event) => event.type)).toEqual([
      'inventory:removed',
      'item:dropped',
      'world:room',
    ])
    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID] })
    expect(events[1]).toEqual({
      type: 'item:dropped',
      items: ['장검'],
      sacrificed: false,
      all: false,
    })
    expect(events[2]).toMatchObject({
      type: 'world:room',
      roomId: room.roomId,
      items: [{ instanceId: `drop:${SWORD_ID}`, name: '장검' }],
    })
  })

  it('소지품에서 빼 새 배열로 등록하고 room.items 끝에 drop:<_id> 바닥 아이템을 붙인다', () => {
    const h = setupItemHandler({ inventory: [sword()] })
    const before = h.registry.get(ACTOR_ID)?.inventory
    const existing = { ...toFloorItem(content({ name: '방패' }), 'i-shield') }
    h.room.items.push(existing)

    createDropHandler(h.deps)(BY_NAME, ACTOR)

    const after = h.registry.get(ACTOR_ID)?.inventory
    expect(after).toEqual([])
    expect(after).not.toBe(before)
    expect(before).toHaveLength(1)
    expect(h.room.items).toEqual([existing, toFloorItem(sword(), `drop:${SWORD_ID}`)])
  })

  it('markObjectDeleted만 1회 부르고 objectDirty·character 마킹은 없다', () => {
    const { marks } = run(BY_NAME)

    expect(marks).toEqual([['objectDeleted', SWORD_ID]])
  })

  it('관찰자는 item:observed{action:drop} → world:room을 받는다', () => {
    const { sendToRoom } = run(BY_NAME)

    const received = receivedBy(sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:observed', 'world:room'])
    expect(received[0]).toEqual({
      type: 'item:observed',
      actor: { characterId: ACTOR_ID, name: '무한도사' },
      action: 'drop',
      itemNames: ['장검'],
      containerName: null,
      amount: null,
      wearflag: null,
    })
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('objectId로 지목해도 같은 결과다', () => {
    const { events } = run({ type: 'item:drop', objectId: SWORD_ID })

    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID] })
  })

  it('판정 전에 은신을 푼다', () => {
    const { deps } = run(BY_NAME)

    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
  })

  it.each<[string, ItemHandlerSetupOptions]>([
    ['일반 방', {}],
    ['제물 방', { room: { flags: roomFlags(RDUMPR) } }],
  ])('%s 성공 처리가 은신 해제된 엔트리를 등록한다(PHIDDN이 되살아나지 않는다)', (_l, options) => {
    const { registry } = run(BY_NAME, { ...options, character: { hidden: { until: NOW + 10 } } })

    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([])
  })
})

describe('createDropHandler — 제물 방(RDUMPR, D9)', () => {
  const SACRIFICE_ROOM = { room: { flags: roomFlags(RDUMPR) } }

  it('본인에게 inventory:removed → item:dropped{sacrificed:true} → character:stats를 돌려준다', () => {
    const { events } = run(BY_NAME, SACRIFICE_ROOM)

    expect(events.map((event) => event.type)).toEqual([
      'inventory:removed',
      'item:dropped',
      'character:stats',
    ])
    expect(events[1]).toEqual({
      type: 'item:dropped',
      items: ['장검'],
      sacrificed: true,
      all: false,
    })
    expect(events[2]).toMatchObject({ type: 'character:stats', gold: 110, experience: 52 })
  })

  it('물건을 없애고 금화 10·경험치 2를 더하며 바닥은 그대로다', () => {
    const { registry, room } = run(BY_NAME, SACRIFICE_ROOM)

    const live = registry.get(ACTOR_ID)
    expect(live?.inventory).toEqual([])
    expect(live?.character.gold).toBe(110)
    expect(live?.character.experience).toBe(52)
    expect(room.items).toEqual([])
  })

  it('마킹 순서는 character → objectDeleted다(더하는 쪽 먼저, D8)', () => {
    const { marks } = run(BY_NAME, SACRIFICE_ROOM)

    expect(marks).toEqual([
      ['character', ACTOR_ID],
      ['objectDeleted', SWORD_ID],
    ])
  })

  it('관찰자는 item:observed만 받고 world:room은 받지 않는다', () => {
    const { sendToRoom } = run(BY_NAME, SACRIFICE_ROOM)

    const received = receivedBy(sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:observed'])
    expect(received[0]).toMatchObject({ action: 'drop', itemNames: ['장검'] })
  })

  it('금화·경험치 가산은 안전 정수 상한에서 멈춘다', () => {
    const max = Number.MAX_SAFE_INTEGER
    const { registry, events } = run(BY_NAME, {
      ...SACRIFICE_ROOM,
      character: { gold: max - 3, experience: max - 1 },
    })

    expect(registry.get(ACTOR_ID)?.character.gold).toBe(max)
    expect(registry.get(ACTOR_ID)?.character.experience).toBe(max)
    expect(events[2]).toMatchObject({ gold: max, experience: max })
  })
})

describe('createDropHandler — 거부는 상태를 바꾸지 않는다', () => {
  it.each<[string, ObjectInstance, string]>([
    ['not-found', sword({ name: '방패', keys: [] }), '당신은 그런것을 갖고 있지 않습니다.'],
    ['quest', sword({ questnum: 2 }), '임무 아이템은 버리지 못합니다.'],
    ['event', sword({ flags: flagsHex(ONEWEV) }), '이벤트 아이템은 버리지 못합니다.'],
    [
      'contents-quest',
      sword({ contains: [content({ questnum: 2 })] }),
      '임무 아이템이 들어있으면 버리지 못합니다.',
    ],
    [
      'contents-event',
      sword({ contains: [content({ flags: flagsHex(ONEWEV) })] }),
      '이벤트 아이템이 들어있으면 버리지 못합니다.',
    ],
  ])('%s → rule_rejected 하나, 상태·마킹·관찰 전송 없음, 은신은 풀린다', (_kind, item, message) => {
    const h = setupItemHandler({ inventory: [item], room: { flags: roomFlags(RDUMPR) } })
    const before = h.registry.get(ACTOR_ID)

    const events = normalizeHandlerEvents(createDropHandler(h.deps)(BY_NAME, ACTOR))

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'c1' }])
    expect(h.registry.get(ACTOR_ID)).toBe(before)
    expect(h.room.items).toEqual([])
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
  })
})

describe('createDropHandler — 투명 행위자 관찰 통지(#259)', () => {
  const INVISIBLE = {
    actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
  }

  it('감지 못하는 관찰자는 item:observed를 받지 않고 world:room만 받는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, OBSERVER_ID).map((event) => event.type)).toEqual(['world:room'])
  })

  it('PDINVI 관찰자는 item:observed와 world:room을 받는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, SEER_ID).map((event) => event.type)).toEqual([
      'item:observed',
      'world:room',
    ])
  })
})

describe('createDropHandler — 지목·조립 방어선', () => {
  it.each<[string, ClientCommand]>([
    ['all', { type: 'item:drop', all: true, id: 'c1' }],
    ['all+이름 필터', { type: 'item:drop', all: true, target: '장검', id: 'c1' }],
  ])(
    '%s는 모두 버리기로 처리되고 은신을 먼저 푼다(이름 지목으로 접지 않는다)',
    (_label, command) => {
      const h = setupItemHandler({ inventory: [sword()] })

      const events = normalizeHandlerEvents(createDropHandler(h.deps)(command, ACTOR))

      expect(events.slice(0, 2)).toEqual([
        { type: 'inventory:removed', ids: [SWORD_ID] },
        { type: 'item:dropped', items: ['장검'], sacrificed: false, all: true },
      ])
      expect(h.registry.get(ACTOR_ID)?.inventory).toEqual([])
      expect(h.marks).toEqual([['objectDeleted', SWORD_ID]])
      expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    },
  )

  it('지목 필드가 없으면(스키마 우회) bad_payload이고 은신을 풀지 않는다', () => {
    const command = { type: 'item:drop', id: 'c1' } as ClientCommand
    const { events, deps, marks } = run(command)

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'bad_payload', correlationId: 'c1' }),
    ])
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(marks).toEqual([])
  })

  it('id와 이름이 함께 오면(스키마 우회) bad_payload다', () => {
    const command = { type: 'item:drop', objectId: SWORD_ID, target: '장검' } as ClientCommand
    const { events } = run(command)

    expect(events[0]).toMatchObject({ type: 'error', code: 'bad_payload' })
  })

  it('라이브 미등록 행위자는 internal이다', () => {
    const { events } = run(BY_NAME, { registered: false })

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
  })

  it('방이 해석되지 않으면 internal이다', () => {
    const h = setupItemHandler({ inventory: [sword()] })
    const handler = createDropHandler({ ...h.deps, resolveRoom: () => undefined })

    const events = normalizeHandlerEvents(handler(BY_NAME, ACTOR))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(h.marks).toEqual([])
  })

  it('item:drop이 아닌 명령은 처리하지 않는다', () => {
    const h = setupItemHandler()

    expect(createDropHandler(h.deps)({ type: 'debug:echo', text: 'x' }, ACTOR)).toBeUndefined()
  })
})
