import { describe, it, expect } from 'vitest'
import type { ClientCommand, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { HELD, SHARP, WIELD } from '../../items/taxonomy.js'
import { OCLSEL, OGOODO } from '../../items/flags.js'
import { floorInstanceIdOf, toFloorItem } from '../../items/toFloorItem.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { BAD_PAYLOAD_MESSAGE } from '../serverEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { createHoldHandler } from './hold.js'
import { roomViewFor } from './itemObservers.js'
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
 * item:hold 핸들러 — 판정 결과(쥠·거부·튕김)를 보고 소지품 교체·바닥 이동·저장 마킹·전투상태 재조립·관찰자 통지·본인
 * 반환을 한다(스펙 §3.2 본인 반환 순서 표, D5·D6·D12·D13·D17). 쥐기에는 소각이 없다. 게이트 행 자체는
 * `items/wear.codes.test.ts`, 지목은 `items/equip.hold.test.ts`, 문구 전수는 `equipMessages.test.ts`가 고정한다.
 */

const TORCH_ID = '650000000000000000000f11'
const SPARE_ID = '650000000000000000000f12'
const SHIELD_ID = '650000000000000000000f13'
const SWORD_ID = '650000000000000000000f14'
const HELD_SLOT = HELD - 1

/** 기준 쥘 물건 — 시드 캐릭터(FIGHTER·성향 1)로 모든 게이트를 통과한다(1d4 → 주사위 합 4). */
function torch(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: TORCH_ID,
    name: '횃불',
    keys: ['횃불'],
    wearflag: HELD,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    ...overrides,
  })
}

/** 앞 자리 소지품 — 위치 불변을 보기 위한 미착용 물건. */
function spare(): ObjectInstance {
  return makeObjectInstance({ _id: SPARE_ID, name: '사과', keys: ['사과'] })
}

/** HELD 칸에 이미 든 물건. */
function shield(): ObjectInstance {
  return torch({ _id: SHIELD_ID, name: '방패', keys: ['방패'], equipped: true, slot: HELD_SLOT })
}

/** 미착용 WIELD 무기 — 쥐기는 무기도 HELD 칸에 둔다(command3.c:887). */
function sword(): ObjectInstance {
  return makeObjectInstance({
    _id: SWORD_ID,
    name: '장검',
    keys: ['장검'],
    type: SHARP,
    wearflag: WIELD,
    ndice: 1,
    sdice: 10,
    pdice: 2,
  })
}

const BY_NAME: ClientCommand = { type: 'item:hold', target: '횃불', id: 'c1' }
const HELD_TORCH = torch({ equipped: true, slot: HELD_SLOT })
const BOUNCING_TORCH = torch({ flags: F_SET(NO_FLAGS, OGOODO) })
const BOUNCING = { inventory: [spare(), BOUNCING_TORCH], character: { alignment: -100 } }
const OCCUPIED = { inventory: [shield(), spare(), torch()] }
const HIDDEN = { character: { hidden: { until: NOW + 10 } } }

function run(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [spare(), torch()], ...options })
  const events = normalizeHandlerEvents(createHoldHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

/** 명령 실행 전에 전투상태를 등록하고 재조립 spy를 받는다. */
function runSeeded(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [spare(), torch()], ...options })
  const registerSpy = h.seedCombatState()
  const events = normalizeHandlerEvents(createHoldHandler(h.deps)(command, ACTOR))
  return { ...h, events, registerSpy }
}

describe('createHoldHandler — 쥐기 성공', () => {
  it('본인에게 inventory:updated → item:equipped{hold, 이름, wearflag null}을 돌려준다', () => {
    const { events } = run(BY_NAME)

    expect(events).toEqual([
      { type: 'inventory:updated', items: [toInventoryItemView(HELD_TORCH)] },
      { type: 'item:equipped', action: 'hold', items: ['횃불'], wearflag: null },
    ])
  })

  it('소지품 위치를 바꾸지 않고 같은 자리 문서를 HELD 칸(slot 16) 착용 상태로 바꾼다', () => {
    const { registry } = run(BY_NAME)

    expect(registry.get(ACTOR_ID)?.inventory).toEqual([spare(), HELD_TORCH])
  })

  it('objectDirty만 1회 마킹한다(캐릭터 마킹 없음)', () => {
    const { marks } = run(BY_NAME)

    expect(marks).toEqual([['objectDirty', TORCH_ID]])
  })

  it('관찰자는 item:observed{hold, wearflag null}만 받는다(world:room 없음)', () => {
    const { sendToRoom } = run(BY_NAME)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([
      {
        type: 'item:observed',
        actor: { characterId: ACTOR_ID, name: '무한도사' },
        action: 'hold',
        itemNames: ['횃불'],
        containerName: null,
        amount: null,
        wearflag: null,
      },
    ])
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('objectId로 지목해도 같은 결과다', () => {
    const { events } = run({ type: 'item:hold', objectId: TORCH_ID, id: 'c1' })

    expect(events[1]).toEqual({
      type: 'item:equipped',
      action: 'hold',
      items: ['횃불'],
      wearflag: null,
    })
  })

  it('WIELD 무기도 HELD 칸(slot 16)에 쥔다', () => {
    const { registry, events } = run(
      { type: 'item:hold', target: '장검', id: 'c1' },
      { inventory: [spare(), sword()] },
    )

    expect(events[1]).toEqual({
      type: 'item:equipped',
      action: 'hold',
      items: ['장검'],
      wearflag: null,
    })
    expect(registry.get(ACTOR_ID)?.inventory[1]).toMatchObject({
      _id: SWORD_ID,
      equipped: true,
      slot: HELD_SLOT,
    })
  })

  it('등록 전투상태를 한 번 재조립한다(§3.7 장비 반영 시점 divergence)', () => {
    const { registerSpy, deps } = runSeeded(BY_NAME)

    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(deps.combatRegistry.get(ACTOR_ID)).toBe(registerSpy.mock.calls[0]?.[0])
  })
})

describe('createHoldHandler — 성향 튕김(바닥 이동, D6)', () => {
  it('본인에게 inventory:removed → item:bounced{hold} → world:room을 돌려준다', () => {
    const { events, deps, room } = run(BY_NAME, BOUNCING)

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [TORCH_ID] },
      { type: 'item:bounced', action: 'hold', itemName: '횃불' },
      roomViewFor(deps, room, ACTOR_ID),
    ])
  })

  it('관찰자는 item:observed{bounce} → world:room을 받는다', () => {
    const { sendToRoom } = run(BY_NAME, BOUNCING)

    const received = receivedBy(sendToRoom, OBSERVER_ID)
    expect(received[0]).toEqual({
      type: 'item:observed',
      actor: { characterId: ACTOR_ID, name: '무한도사' },
      action: 'bounce',
      itemNames: ['횃불'],
      containerName: null,
      amount: null,
      wearflag: null,
    })
    expect(received.map((event) => event.type)).toEqual(['item:observed', 'world:room'])
  })

  it('물건은 소지품에서 빠져 방 바닥 끝에 drop:<_id>로 놓이고 objectDeleted 1회다', () => {
    const { registry, room, marks } = run(BY_NAME, BOUNCING)

    expect(registry.get(ACTOR_ID)?.inventory).toEqual([spare()])
    expect(room.items.at(-1)).toEqual(toFloorItem(BOUNCING_TORCH, floorInstanceIdOf(TORCH_ID)))
    expect(marks).toEqual([['objectDeleted', TORCH_ID]])
  })

  it('등록 전투상태가 있어도 재조립하지 않는다(D12)', () => {
    const { registerSpy } = runSeeded(BY_NAME, BOUNCING)

    expect(registerSpy).toHaveBeenCalledTimes(0)
  })
})

describe('createHoldHandler — 투명 행위자 관찰 통지(#259)', () => {
  const INVISIBLE = {
    actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
  }

  it('감지 못하는 관찰자는 item:observed를 받지 않는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([])
  })

  it('PDINVI 관찰자는 item:observed를 받는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, SEER_ID).map((event) => event.type)).toEqual(['item:observed'])
  })
})

describe('createHoldHandler — 규칙 거부(상관 키 반향, 상태 불변)', () => {
  it.each<[string, ClientCommand, ItemHandlerSetupOptions, string]>([
    [
      'not-holdable(고정 문구)',
      BY_NAME,
      { inventory: [spare(), torch({ wearflag: 1 })] },
      '당신은 그것을 쥘 수 없습니다.',
    ],
    ['held-occupied(고정 문구)', BY_NAME, OCCUPIED, '당신은 이미 다른것을 쥐고 있습니다.'],
    [
      'class(이름 보간)',
      BY_NAME,
      { inventory: [spare(), torch({ flags: F_SET(NO_FLAGS, OCLSEL) })] },
      '횃불은(는) 당신의 직업에 맞지 않습니다.',
    ],
    [
      'not-found(이름 지목 실패)',
      { type: 'item:hold', target: '방패', id: 'c1' },
      {},
      '당신은 그런 것을 가지고 있지 않습니다.',
    ],
    [
      'not-found(id 지목 실패)',
      { type: 'item:hold', objectId: 'nope', id: 'c1' },
      {},
      '당신은 그런 것을 가지고 있지 않습니다.',
    ],
  ])(
    '%s는 error{rule_rejected} 하나이고 상태·마킹·관찰이 없다',
    (_label, command, options, message) => {
      const h = setupItemHandler({ inventory: [spare(), torch()], ...options })
      const before = h.registry.get(ACTOR_ID)?.inventory

      const events = normalizeHandlerEvents(createHoldHandler(h.deps)(command, ACTOR))

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'c1' },
      ])
      expect(h.registry.get(ACTOR_ID)?.inventory).toBe(before)
      expect(h.room.items).toEqual([])
      expect(h.marks).toEqual([])
      expect(h.sendToRoom).not.toHaveBeenCalled()
    },
  )

  it('거부는 전투상태를 재조립하지 않는다', () => {
    const { registerSpy, events } = runSeeded(BY_NAME, OCCUPIED)

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 이미 다른것을 쥐고 있습니다.',
        correlationId: 'c1',
      },
    ])
    expect(registerSpy).toHaveBeenCalledTimes(0)
  })

  it('id 없는 명령의 거부에는 correlationId 키가 없다', () => {
    const { events } = run({ type: 'item:hold', target: '방패' })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(events[0]).not.toHaveProperty('correlationId')
  })
})

describe('createHoldHandler — 은신 해제 엔트리', () => {
  it('성공 뒤 같은 엔트리가 hidden null이면서 물건이 HELD 칸(slot 16) 착용 상태다', () => {
    const { registry, deps, marks } = run(BY_NAME, HIDDEN)

    const after = registry.get(ACTOR_ID)
    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(after?.character.hidden).toBeNull()
    expect(after?.inventory[1]).toMatchObject({ _id: TORCH_ID, equipped: true, slot: 16 })
    expect(marks).toEqual([['objectDirty', TORCH_ID]])
  })

  it('튕김 뒤 같은 엔트리가 hidden null이면서 물건이 소지품에 없다', () => {
    const { registry, marks } = run(BY_NAME, {
      ...BOUNCING,
      character: { ...BOUNCING.character, ...HIDDEN.character },
    })

    const after = registry.get(ACTOR_ID)
    expect(after?.character.hidden).toBeNull()
    expect(after?.character.alignment).toBe(-100)
    expect(after?.inventory.map((doc) => doc._id)).toEqual([SPARE_ID])
    expect(marks).toEqual([['objectDeleted', TORCH_ID]])
  })

  it('게이트 거부(held-occupied) 뒤에도 hidden이 null이다', () => {
    const { registry, events, marks } = run(BY_NAME, { ...OCCUPIED, ...HIDDEN })

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 이미 다른것을 쥐고 있습니다.',
        correlationId: 'c1',
      },
    ])
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(marks).toEqual([])
  })
})

describe('createHoldHandler — 지목·조립 방어선', () => {
  it('지목 필드가 없으면(스키마 우회) bad_payload(상관 키 반향)이고 은신을 풀지 않는다', () => {
    const command = { type: 'item:hold', id: 'c1' } as ClientCommand
    const { events, deps, marks } = run(command)

    expect(events).toEqual([
      { type: 'error', code: 'bad_payload', message: BAD_PAYLOAD_MESSAGE, correlationId: 'c1' },
    ])
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(marks).toEqual([])
  })

  it('라이브 미등록 행위자는 internal(상관 키 반향)이다', () => {
    const { events } = run(BY_NAME, { registered: false })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c1' }),
    ])
  })

  it('item:hold가 아닌 명령은 처리하지 않는다', () => {
    const h = setupItemHandler()

    expect(createHoldHandler(h.deps)({ type: 'inventory:list' }, ACTOR)).toBeUndefined()
  })
})
