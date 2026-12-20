import { describe, it, expect } from 'vitest'
import type { ClientCommand, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { OEVENT, ONEWEV } from '../../items/flags.js'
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
 * `모두` 버리기 — `item:drop{all:true, target?}`(오라클 `drop_all_rom`, command2.c:1492-1574). 대상 규칙 자체는
 * `items/all.test.ts`의 `planDropAll`이 고정하고, 여기서는 상태 변경·저장 마킹 순서(D8)·제물 보상(D9)·통지·은신
 * 해제 시점(1278 — `모두` 분기보다 앞)을 본다.
 */

const SWORD_ID = '650000000000000000000aaa'
const SHIELD_ID = '650000000000000000000bbb'
const HELM_ID = '650000000000000000000ccc'
const BOUND_ID = '650000000000000000000ddd'

const sword = makeObjectInstance({ _id: SWORD_ID, name: '장검', keys: ['검'] })
const shield = makeObjectInstance({ _id: SHIELD_ID, name: '방패' })
const helm = makeObjectInstance({ _id: HELM_ID, name: '투구', equipped: true, slot: 0 })
const bound = makeObjectInstance({ _id: BOUND_ID, name: '귀속검', flags: flagsHex(ONEWEV) })

/** 착용 투구·ONEWEV는 남고 장검·방패만 버려지는 소지품(소지품 순서). */
const INVENTORY: readonly ObjectInstance[] = [sword, helm, bound, shield]

const ALL: ClientCommand = { type: 'item:drop', all: true, id: 'c1' }
const SACRIFICE_ROOM = { room: { flags: roomFlags(RDUMPR) } }

function run(command: ClientCommand = ALL, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: INVENTORY, ...options })
  const before = h.registry.get(ACTOR_ID)
  const events = normalizeHandlerEvents(createDropHandler(h.deps)(command, ACTOR))
  return { ...h, before, events }
}

describe('handleDropAll — 일반 방', () => {
  it('본인에게 inventory:removed{ids} → item:dropped → world:room을 돌려준다(제거 델타 1회)', () => {
    const { events, room } = run()

    expect(events.map((event) => event.type)).toEqual([
      'inventory:removed',
      'item:dropped',
      'world:room',
    ])
    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID, SHIELD_ID] })
    expect(events[1]).toEqual({
      type: 'item:dropped',
      items: ['장검', '방패'],
      sacrificed: false,
      all: true,
    })
    expect(events[2]).toMatchObject({ type: 'world:room', roomId: room.roomId })
  })

  it('소지품 순서대로 drop:<_id> 바닥 아이템을 하나씩 이름 순서 자리에 넣는다', () => {
    const h = setupItemHandler({ inventory: INVENTORY })
    const existing = toFloorItem(makeObjectInstance({ name: '돌' }), 'i-stone')
    h.room.items.push(existing)

    createDropHandler(h.deps)(ALL, ACTOR)

    // '돌' < '방패' < '장검'(EUC-KR 바이트).
    expect(h.room.items).toEqual([
      existing,
      toFloorItem(shield, `drop:${SHIELD_ID}`),
      toFloorItem(sword, `drop:${SWORD_ID}`),
    ])
  })

  it('남은 소지품(착용·건너뛴 것)을 새 배열로 등록하고 입력 배열은 바꾸지 않는다', () => {
    const { registry, before } = run()

    const after = registry.get(ACTOR_ID)?.inventory
    expect(after).toEqual([helm, bound])
    expect(after).not.toBe(before?.inventory)
    expect(before?.inventory).toEqual(INVENTORY)
  })

  it('markObjectDeleted를 소지품 순서대로 각 1회 부르고 character·objectDirty 마킹은 없다', () => {
    const { marks } = run()

    expect(marks).toEqual([
      ['objectDeleted', SWORD_ID],
      ['objectDeleted', SHIELD_ID],
    ])
  })

  it('관찰자는 item:observed{action:drop, itemNames} → world:room을 한 번씩 받는다', () => {
    const { sendToRoom } = run()

    const received = receivedBy(sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:observed', 'world:room'])
    expect(received[0]).toEqual({
      type: 'item:observed',
      actor: { characterId: ACTOR_ID, name: '무한도사' },
      action: 'drop',
      itemNames: ['장검', '방패'],
      containerName: null,
      amount: null,
      wearflag: null,
    })
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('이름 필터(target)와 맞는 것만 버린다', () => {
    const { events, registry } = run({ type: 'item:drop', all: true, target: '검', id: 'c1' })

    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID] })
    expect(events[1]).toMatchObject({ items: ['장검'] })
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([helm, bound, shield])
  })
})

describe('handleDropAll — 제물 방(RDUMPR, D9)', () => {
  it('본인에게 inventory:removed → item:dropped{sacrificed:true} → character:stats를 돌려준다', () => {
    const { events } = run(ALL, SACRIFICE_ROOM)

    expect(events.map((event) => event.type)).toEqual([
      'inventory:removed',
      'item:dropped',
      'character:stats',
    ])
    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID, SHIELD_ID] })
    expect(events[1]).toEqual({
      type: 'item:dropped',
      items: ['장검', '방패'],
      sacrificed: true,
      all: true,
    })
    expect(events[2]).toMatchObject({ type: 'character:stats', gold: 120, experience: 50 })
  })

  it('물건마다 금화 10을 더하고 경험치는 그대로이며 바닥은 바뀌지 않는다', () => {
    const { registry, room } = run(ALL, SACRIFICE_ROOM)

    const live = registry.get(ACTOR_ID)
    expect(live?.inventory).toEqual([helm, bound])
    expect(live?.character.gold).toBe(120)
    expect(live?.character.experience).toBe(50)
    expect(room.items).toEqual([])
  })

  it('마킹 순서는 character → objectDeleted×N이다(더하는 쪽 먼저, D8)', () => {
    const { marks } = run(ALL, SACRIFICE_ROOM)

    expect(marks).toEqual([
      ['character', ACTOR_ID],
      ['objectDeleted', SWORD_ID],
      ['objectDeleted', SHIELD_ID],
    ])
  })

  it('관찰자는 item:observed만 받고 world:room은 받지 않는다', () => {
    const { sendToRoom } = run(ALL, SACRIFICE_ROOM)

    const received = receivedBy(sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:observed'])
    expect(received[0]).toMatchObject({ action: 'drop', itemNames: ['장검', '방패'] })
  })

  it('금화 가산은 안전 정수 상한에서 멈춘다', () => {
    const max = Number.MAX_SAFE_INTEGER
    const { registry, events } = run(ALL, { ...SACRIFICE_ROOM, character: { gold: max - 5 } })

    expect(registry.get(ACTOR_ID)?.character.gold).toBe(max)
    expect(events[2]).toMatchObject({ gold: max })
  })
})

describe('handleDropAll — 전부 실패는 error 하나, 상태 불변', () => {
  const EVENT_ITEM = makeObjectInstance({ _id: 'o-e', name: '증표', flags: flagsHex(OEVENT) })
  const QUEST_ITEM = makeObjectInstance({ _id: 'o-q', name: '편지', questnum: 2 })

  it.each<[string, ItemHandlerSetupOptions, ClientCommand, string]>([
    [
      'OEVENT 소지품(event-locked)',
      { inventory: [sword, EVENT_ITEM] },
      ALL,
      '임무 아이템이 있어 모두 버릴 수 없습니다.',
    ],
    [
      'DM의 퀘스트 소지품(event-locked, DM 예외 없음)',
      { inventory: [sword, QUEST_ITEM], character: { class: 12 } },
      ALL,
      '임무 아이템이 있어 모두 버릴 수 없습니다.',
    ],
    ['빈 소지품(empty)', { inventory: [] }, ALL, '당신은 아무것도 가지고 있지 않습니다.'],
    [
      '착용·ONEWEV뿐(empty)',
      { inventory: [helm, bound] },
      ALL,
      '당신은 아무것도 가지고 있지 않습니다.',
    ],
    [
      '필터와 맞는 것 없음(empty)',
      {},
      { type: 'item:drop', all: true, target: '갑옷', id: 'c1' },
      '당신은 아무것도 가지고 있지 않습니다.',
    ],
  ])('%s', (_label, options, command, message) => {
    const h = setupItemHandler({ inventory: INVENTORY, ...SACRIFICE_ROOM, ...options })
    const inventoryBefore = h.registry.get(ACTOR_ID)?.inventory

    const events = normalizeHandlerEvents(createDropHandler(h.deps)(command, ACTOR))

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'c1' }])
    expect(h.registry.get(ACTOR_ID)?.inventory).toBe(inventoryBefore)
    expect(h.registry.get(ACTOR_ID)?.character.gold).toBe(100)
    expect(h.room.items).toEqual([])
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('handleDropAll — 은신 해제 시점(오라클 1278, `모두` 분기보다 앞)', () => {
  const HIDDEN = { character: { hidden: { until: NOW + 10 } } }

  it.each<[string, ItemHandlerSetupOptions]>([
    ['성공', {}],
    ['제물 방 성공', SACRIFICE_ROOM],
    ['empty 거부', { inventory: [] }],
    ['event-locked 거부', { inventory: [makeObjectInstance({ questnum: 1 })] }],
  ])('%s여도 은신이 풀리고 되살아나지 않는다', (_label, options) => {
    const { deps, registry } = run(ALL, { ...HIDDEN, ...options })

    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
  })

  it('은신 해제가 엔트리를 돌려주지 않으면 조회한 라이브 엔트리로 처리한다', () => {
    const h = setupItemHandler({ inventory: INVENTORY })
    const deps = { ...h.deps, releaseStealth: () => undefined }

    const events = normalizeHandlerEvents(createDropHandler(deps)(ALL, ACTOR))

    expect(events[0]).toEqual({ type: 'inventory:removed', ids: [SWORD_ID, SHIELD_ID] })
  })

  it('필터 없는 {all:true}도 bad_payload 없이 처리된다', () => {
    const { events } = run({ type: 'item:drop', all: true })

    expect(events[0]).toMatchObject({ type: 'inventory:removed' })
  })
})

describe('handleDropAll — 투명 행위자 관찰 통지(#259)', () => {
  const INVISIBLE = {
    actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
  }

  it('감지 못하는 관찰자는 item:observed를 받지 않고 world:room만 받는다', () => {
    const { sendToRoom } = run(ALL, INVISIBLE)

    expect(receivedBy(sendToRoom, OBSERVER_ID).map((event) => event.type)).toEqual(['world:room'])
  })

  it('PDINVI 관찰자는 item:observed와 world:room을 받는다', () => {
    const { sendToRoom } = run(ALL, INVISIBLE)

    expect(receivedBy(sendToRoom, SEER_ID).map((event) => event.type)).toEqual([
      'item:observed',
      'world:room',
    ])
  })
})

describe('handleDropAll — 이름 순서 삽입(D9)', () => {
  it('소지품 순서대로 하나씩 (이름, adjustment) 순서 자리에 넣는다(전체 정렬이 아니다)', () => {
    const h = setupItemHandler({ inventory: INVENTORY })
    const helm2 = toFloorItem(makeObjectInstance({ name: '투구' }), 'i-helm')
    const mask = toFloorItem(makeObjectInstance({ name: '가면' }), 'i-mask')
    h.room.items.push(helm2, mask)

    const events = normalizeHandlerEvents(createDropHandler(h.deps)(ALL, ACTOR))

    // 장검 → 투구 앞, 방패 → 장검 앞. 가면은 정렬되지 않은 채 끝에 남는다.
    const order = [`drop:${SHIELD_ID}`, `drop:${SWORD_ID}`, 'i-helm', 'i-mask']
    expect(h.room.items.map((item) => item.instanceId)).toEqual(order)
    expect(events.at(-1)).toMatchObject({
      type: 'world:room',
      items: order.map((instanceId) => ({ instanceId })),
    })
  })
})
