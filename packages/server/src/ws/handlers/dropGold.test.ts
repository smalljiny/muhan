import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { makeMoneyItem } from '../../items/moneyItem.js'
import { MONEY } from '../../items/taxonomy.js'
import { PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, roomFlags } from '../../world/roomFixtures.testutil.js'
import { RDUMPR } from '../../world/roomFlags.js'
import { normalizeHandlerEvents } from '../router.js'
import { createDropGoldHandler } from './dropGold.js'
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
 * item:dropGold 핸들러 — 오라클 `drop_money`(command2.c:1444-1483). 판정은 `resolveDropGold`
 * (`items/drop.test.ts`)가 고정하고, 여기서는 소지금 차감·MONEY 바닥 아이템 추가·저장 마킹·관찰자 통지·본인
 * 반환을 본다(스펙 §3.1·§3.2, D6).
 */

/** 픽스처 `newObjectId`의 첫 값(결정적 시퀀스). */
const FIRST_OBJECT_ID = '650000000000000000000001'
const DROP_30: ClientCommand = { type: 'item:dropGold', amount: 30, id: 'c1' }

function run(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler(options)
  const events = normalizeHandlerEvents(createDropGoldHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

describe('createDropGoldHandler — 성공', () => {
  it('본인에게 item:droppedGold → character:stats → world:room을 돌려준다', () => {
    const { events, room } = run(DROP_30)

    expect(events.map((event) => event.type)).toEqual([
      'item:droppedGold',
      'character:stats',
      'world:room',
    ])
    expect(events[0]).toEqual({ type: 'item:droppedGold', amount: 30, gold: 70 })
    expect(events[1]).toMatchObject({ type: 'character:stats', gold: 70 })
    expect(events[2]).toMatchObject({
      type: 'world:room',
      roomId: room.roomId,
      items: [{ instanceId: `drop:${FIRST_OBJECT_ID}`, name: '30냥' }],
    })
  })

  it('소지금을 빼 새 엔트리로 등록하고 room.items 이름 순서 자리에 drop:<newObjectId> MONEY 아이템을 넣는다', () => {
    const h = setupItemHandler()
    const before = h.registry.get(ACTOR_ID)
    const existing = makeMoneyItem(5, 'i-old')
    h.room.items.push(existing)

    createDropGoldHandler(h.deps)(DROP_30, ACTOR)

    const after = h.registry.get(ACTOR_ID)
    expect(after?.character.gold).toBe(70)
    expect(after).not.toBe(before)
    expect(before?.character.gold).toBe(100)
    // '30냥' < '5냥'(ASCII '3' < '5').
    expect(h.room.items).toEqual([makeMoneyItem(30, `drop:${FIRST_OBJECT_ID}`), existing])
    expect(h.room.items[0]?.type).toBe(MONEY)
  })

  it('소지금 전부를 버리면 0냥이 남는다', () => {
    const { events, registry } = run({ type: 'item:dropGold', amount: 100 })

    expect(events[0]).toEqual({ type: 'item:droppedGold', amount: 100, gold: 0 })
    expect(registry.get(ACTOR_ID)?.character.gold).toBe(0)
  })

  it('markCharacterDirty만 1회 부른다', () => {
    const { marks } = run(DROP_30)

    expect(marks).toEqual([['character', ACTOR_ID]])
  })

  it('관찰자는 item:observed{drop, itemNames:[], amount} → world:room을 받는다', () => {
    const { sendToRoom } = run(DROP_30)

    const received = receivedBy(sendToRoom, OBSERVER_ID)
    expect(received.map((event) => event.type)).toEqual(['item:observed', 'world:room'])
    expect(received[0]).toEqual({
      type: 'item:observed',
      actor: { characterId: ACTOR_ID, name: '무한도사' },
      action: 'drop',
      itemNames: [],
      containerName: null,
      amount: 30,
      wearflag: null,
    })
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('제물 방(RDUMPR)에서도 금화는 바닥에 남는다(drop_money에 제물 처리 없음)', () => {
    const { events, room, registry } = run(DROP_30, { room: { flags: roomFlags(RDUMPR) } })

    expect(events.map((event) => event.type)).toEqual([
      'item:droppedGold',
      'character:stats',
      'world:room',
    ])
    expect(room.items).toEqual([makeMoneyItem(30, `drop:${FIRST_OBJECT_ID}`)])
    expect(registry.get(ACTOR_ID)?.character.experience).toBe(50)
  })

  it('판정 전에 은신을 풀고, 성공 처리가 은신 해제된 엔트리를 등록한다(PHIDDN이 되살아나지 않는다)', () => {
    const { registry, deps } = run(DROP_30, { character: { hidden: { until: NOW + 10 } } })

    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(registry.get(ACTOR_ID)?.character.gold).toBe(70)
  })
})

describe('createDropGoldHandler — 거부는 상태를 바꾸지 않는다', () => {
  it.each<[string, number, string]>([
    ['negative', 0, '돈의 단위는 음수가 될수 없습니다.'],
    ['insufficient', 101, '당신은 그만큼의 돈을 가지고 있지 않습니다.'],
  ])('%s → rule_rejected 하나, 상태·마킹·관찰 전송 없음, 은신은 풀린다', (_k, amount, message) => {
    const h = setupItemHandler()
    const before = h.registry.get(ACTOR_ID)
    const command = { type: 'item:dropGold', amount, id: 'c1' } as ClientCommand

    const events = normalizeHandlerEvents(createDropGoldHandler(h.deps)(command, ACTOR))

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'c1' }])
    expect(h.registry.get(ACTOR_ID)).toBe(before)
    expect(h.room.items).toEqual([])
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
  })
})

describe('createDropGoldHandler — 투명 행위자 관찰 통지(#259)', () => {
  const INVISIBLE = {
    actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
  }

  it('감지 못하는 관찰자는 item:observed를 받지 않고 world:room만 받는다', () => {
    const { sendToRoom } = run(DROP_30, INVISIBLE)

    expect(receivedBy(sendToRoom, OBSERVER_ID).map((event) => event.type)).toEqual(['world:room'])
  })

  it('PDINVI 관찰자는 item:observed와 world:room을 받는다', () => {
    const { sendToRoom } = run(DROP_30, INVISIBLE)

    expect(receivedBy(sendToRoom, SEER_ID).map((event) => event.type)).toEqual([
      'item:observed',
      'world:room',
    ])
  })
})

describe('createDropGoldHandler — 조립·입력 방어선', () => {
  it('금액이 안전 정수가 아니면(스키마 우회) bad_payload이고 은신을 풀지 않는다', () => {
    const command = { type: 'item:dropGold', amount: Number.NaN, id: 'c1' } as ClientCommand
    const { events, deps, marks } = run(command)

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'bad_payload', correlationId: 'c1' }),
    ])
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(marks).toEqual([])
  })

  it('라이브 미등록 행위자는 internal이다', () => {
    const { events } = run(DROP_30, { registered: false })

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
  })

  it('방이 해석되지 않으면 internal이다', () => {
    const h = setupItemHandler()
    const handler = createDropGoldHandler({ ...h.deps, resolveRoom: () => undefined })

    const events = normalizeHandlerEvents(handler(DROP_30, ACTOR))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(h.marks).toEqual([])
  })

  it('item:dropGold가 아닌 명령은 처리하지 않는다', () => {
    const h = setupItemHandler()

    expect(createDropGoldHandler(h.deps)({ type: 'debug:echo', text: 'x' }, ACTOR)).toBeUndefined()
  })
})

describe('createDropGoldHandler — 확인 순서(라이브·방 조회 → 금액 지목 검증)', () => {
  const NAN_DROP = { type: 'item:dropGold', amount: Number.NaN, id: 'c1' } as ClientCommand

  it('라이브 미등록이면 금액 방어선보다 먼저 internal이다', () => {
    const { events } = run(NAN_DROP, { registered: false })

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
  })

  it('방이 해석되지 않으면 금액 방어선보다 먼저 internal이다', () => {
    const h = setupItemHandler()
    const handler = createDropGoldHandler({ ...h.deps, resolveRoom: () => undefined })

    const events = normalizeHandlerEvents(handler(NAN_DROP, ACTOR))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
  })
})

describe('createDropGoldHandler — 이름 순서 삽입(D9)', () => {
  it('금화 바닥 아이템을 이름(EUC-KR 바이트) 순서 자리에 넣는다', () => {
    const h = setupItemHandler()
    const old = makeMoneyItem(5, 'i-old')
    const shield = makeMoneyItem(1, 'i-shield')
    const items = [old, { ...shield, name: '방패' }]
    h.room.items.push(...items)

    const events = normalizeHandlerEvents(createDropGoldHandler(h.deps)(DROP_30, ACTOR))

    // '30냥' < '5냥'(ASCII '3' < '5') < '방패'(한글 2바이트).
    const order = [`drop:${FIRST_OBJECT_ID}`, 'i-old', 'i-shield']
    expect(h.room.items.map((item) => item.instanceId)).toEqual(order)
    expect(events.at(-1)).toMatchObject({
      type: 'world:room',
      items: order.map((instanceId) => ({ instanceId })),
    })
  })
})
