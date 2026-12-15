import { describe, it, expect } from 'vitest'
import type { ClientCommand, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR, BODY, HEAD, LEGS } from '../../items/taxonomy.js'
import { F_SET, OCURSE, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { normalizeHandlerEvents } from '../router.js'
import { BAD_PAYLOAD_MESSAGE } from '../serverEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { createRemoveHandler } from './remove.js'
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
 * item:remove 핸들러(단일·`모두` 벗기) — 판정 결과(벗김·저주·미착용·빈 결과)를 보고 소지품 교체·저장 마킹·전투상태
 * 재조립·관찰자 통지·본인 반환을 한다(스펙 §3.2 본인 반환 순서 표, §3.7, D9·D12·D13·D17). 지목·저주 판정 자체는
 * `items/equip.remove.test.ts`가 고정한다.
 */

const LEGS_ID = '650000000000000000000f01'
const SPARE_ID = '650000000000000000000f02'
const BODY_ID = '650000000000000000000f03'
const HELMET_ID = '650000000000000000000f04'

const CURSED = F_SET(NO_FLAGS, OCURSE)

/** 착용 방어구 — 슬롯은 wearflag-1. */
function worn(id: string, name: string, wearflag: number, overrides: Partial<ObjectInstance> = {}) {
  return makeObjectInstance({
    _id: id,
    name,
    keys: [name],
    type: ARMOR,
    wearflag,
    armor: 3,
    shotsmax: 10,
    shotscur: 10,
    equipped: true,
    slot: wearflag - 1,
    ...overrides,
  })
}

function unequipped(doc: ObjectInstance): ObjectInstance {
  return { ...doc, equipped: false, slot: null }
}

// 배열 순서(바지, 사과, 갑옷)와 슬롯 순서(갑옷 BODY 0, 바지 LEGS 2)를 엇갈리게 둔다.
const LEGS_ARMOR = worn(LEGS_ID, '바지', LEGS)
const SPARE = makeObjectInstance({ _id: SPARE_ID, name: '사과', keys: ['사과'] })
const BODY_ARMOR = worn(BODY_ID, '갑옷', BODY)
const CURSED_HELMET = worn(HELMET_ID, '투구', HEAD, { flags: CURSED })

const BASE_INVENTORY = [LEGS_ARMOR, SPARE, BODY_ARMOR]

const BY_NAME: ClientCommand = { type: 'item:remove', target: '갑옷', id: 'c1' }
const ALL: ClientCommand = { type: 'item:remove', all: true, id: 'c1' }
const CURSED_SETUP = { inventory: [CURSED_HELMET, SPARE, BODY_ARMOR] }
const CURSED_BY_NAME: ClientCommand = { type: 'item:remove', target: '투구', id: 'c1' }

const CURSED_MESSAGE = '이쿠! 그것이 몸에서 떨어지지 않습니다! 저주받은 물건 같군요.'
const NOT_WORN_MESSAGE = '당신은 그것을 입고 있지 않습니다.'
const NOTHING_WORN_MESSAGE = '당신은 걸치고 있는게 아무것도 없습니다.'

function run(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: BASE_INVENTORY, ...options })
  const events = normalizeHandlerEvents(createRemoveHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

/** 명령 실행 전에 전투상태를 등록하고 재조립 spy를 받는다. */
function runSeeded(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: BASE_INVENTORY, ...options })
  const registerSpy = h.seedCombatState()
  const events = normalizeHandlerEvents(createRemoveHandler(h.deps)(command, ACTOR))
  return { ...h, events, registerSpy }
}

function rejected(message: string) {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId: 'c1' }]
}

function observed(itemNames: readonly string[]) {
  return {
    type: 'item:observed',
    actor: { characterId: ACTOR_ID, name: '무한도사' },
    action: 'remove',
    itemNames,
    containerName: null,
    amount: null,
    wearflag: null,
  }
}

describe('createRemoveHandler — 단일 벗기 성공', () => {
  it('본인에게 inventory:updated → item:unequipped{[이름]}을 돌려준다', () => {
    const { events } = run(BY_NAME)

    expect(events).toEqual([
      { type: 'inventory:updated', items: [toInventoryItemView(unequipped(BODY_ARMOR))] },
      { type: 'item:unequipped', items: ['갑옷'] },
    ])
  })

  it('소지품 위치를 바꾸지 않고 같은 자리 문서를 equipped:false, slot:null로 바꾼다(§3.7)', () => {
    const { registry } = run(BY_NAME)

    expect(registry.get(ACTOR_ID)?.inventory).toEqual([LEGS_ARMOR, SPARE, unequipped(BODY_ARMOR)])
  })

  it('objectDirty만 1회 마킹한다(캐릭터 마킹 없음)', () => {
    const { marks } = run(BY_NAME)

    expect(marks).toEqual([['objectDirty', BODY_ID]])
  })

  it('관찰자는 item:observed{remove, wearflag:null}만 받는다(world:room 없음)', () => {
    const { sendToRoom } = run(BY_NAME)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed(['갑옷'])])
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('objectId로 지목해도 같은 결과다', () => {
    const { events } = run({ type: 'item:remove', objectId: LEGS_ID, id: 'c1' })

    expect(events).toEqual([
      { type: 'inventory:updated', items: [toInventoryItemView(unequipped(LEGS_ARMOR))] },
      { type: 'item:unequipped', items: ['바지'] },
    ])
  })

  it('등록 전투상태를 한 번 재조립하고 새 armor에서 벗은 장비가 빠진다', () => {
    const { registerSpy, registry } = runSeeded(BY_NAME)
    const after = registry.get(ACTOR_ID)
    if (after === undefined) throw new Error('행위자 미등록')
    const expected = assemblePlayerCombatState(after, composeCharacterFlags(after.character, NOW))
    const before = assemblePlayerCombatState({ ...after, inventory: BASE_INVENTORY }, NO_FLAGS)

    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(registerSpy.mock.calls[0]?.[0].armor).toBe(expected.armor)
    expect(expected.armor).not.toBe(before.armor)
  })
})

describe('createRemoveHandler — 투명 행위자 관찰 통지(#259)', () => {
  const INVISIBLE = {
    actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
  }

  it('감지 못하는 관찰자는 item:observed를 받지 않고 PDINVI 관찰자는 받는다', () => {
    const { sendToRoom } = run(BY_NAME, INVISIBLE)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(sendToRoom, SEER_ID).map((event) => event.type)).toEqual(['item:observed'])
  })
})

describe('createRemoveHandler — 단일 거부(상관 키 반향, 상태 불변)', () => {
  it.each<[string, ClientCommand, ItemHandlerSetupOptions, string]>([
    ['저주(cursed)', CURSED_BY_NAME, CURSED_SETUP, CURSED_MESSAGE],
    [
      '미착용 이름 지목(not-worn)',
      { type: 'item:remove', target: '사과', id: 'c1' },
      {},
      NOT_WORN_MESSAGE,
    ],
    [
      '미착용 id 지목(not-worn)',
      { type: 'item:remove', objectId: SPARE_ID, id: 'c1' },
      {},
      NOT_WORN_MESSAGE,
    ],
  ])(
    '%s는 error{rule_rejected} 하나이고 상태·마킹·관찰이 없다',
    (_label, command, options, message) => {
      const h = setupItemHandler({ inventory: BASE_INVENTORY, ...options })
      const before = h.registry.get(ACTOR_ID)?.inventory

      const events = normalizeHandlerEvents(createRemoveHandler(h.deps)(command, ACTOR))

      expect(events).toEqual(rejected(message))
      expect(h.registry.get(ACTOR_ID)?.inventory).toBe(before)
      expect(h.marks).toEqual([])
      expect(h.sendToRoom).not.toHaveBeenCalled()
    },
  )

  it('저주 거부는 전투상태를 재조립하지 않는다', () => {
    const { registerSpy, events } = runSeeded(CURSED_BY_NAME, CURSED_SETUP)

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: CURSED_MESSAGE, correlationId: 'c1' },
    ])
    expect(registerSpy).toHaveBeenCalledTimes(0)
  })

  it('미착용 거부는 전투상태를 재조립하지 않는다', () => {
    const { registerSpy, events } = runSeeded({ type: 'item:remove', target: '사과', id: 'c1' })

    expect(events).toEqual(rejected(NOT_WORN_MESSAGE))
    expect(registerSpy).toHaveBeenCalledTimes(0)
  })

  it('id 없는 명령의 거부에는 correlationId 키가 없다', () => {
    const { events } = run({ type: 'item:remove', target: '사과' })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(events[0]).not.toHaveProperty('correlationId')
  })
})

describe('createRemoveHandler — 모두 벗기', () => {
  const WITH_CURSE = { inventory: [LEGS_ARMOR, CURSED_HELMET, SPARE, BODY_ARMOR] }

  it('본인에게 inventory:updated{슬롯 순서} → item:unequipped{슬롯 순서 이름}을 돌려준다', () => {
    const { events } = run(ALL)

    expect(events).toEqual([
      {
        type: 'inventory:updated',
        items: [unequipped(BODY_ARMOR), unequipped(LEGS_ARMOR)].map(toInventoryItemView),
      },
      { type: 'item:unequipped', items: ['갑옷', '바지'] },
    ])
  })

  it('관찰자는 item:observed{remove, 슬롯 순서 이름}을 한 번 받는다', () => {
    const { sendToRoom } = run(ALL)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([observed(['갑옷', '바지'])])
  })

  it('objectDirty를 슬롯 순서로 벗긴 개수만큼 마킹하고 소지품 위치는 그대로다', () => {
    const { marks, registry } = run(ALL)

    expect(marks).toEqual([
      ['objectDirty', BODY_ID],
      ['objectDirty', LEGS_ID],
    ])
    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      unequipped(LEGS_ARMOR),
      SPARE,
      unequipped(BODY_ARMOR),
    ])
  })

  it('저주품은 착용 상태로 남는다', () => {
    const { events, registry, marks } = run(ALL, WITH_CURSE)

    expect(events[1]).toEqual({ type: 'item:unequipped', items: ['갑옷', '바지'] })
    expect(registry.get(ACTOR_ID)?.inventory[1]).toBe(CURSED_HELMET)
    expect(marks.map(([, id]) => id)).not.toContain(HELMET_ID)
  })

  it('둘 이상 벗겨도 전투상태를 한 번만 재조립한다', () => {
    const { registerSpy, registry } = runSeeded(ALL, WITH_CURSE)
    const after = registry.get(ACTOR_ID)
    if (after === undefined) throw new Error('행위자 미등록')
    const expected = assemblePlayerCombatState(after, composeCharacterFlags(after.character, NOW))

    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(registerSpy.mock.calls[0]?.[0].armor).toBe(expected.armor)
  })
})

describe('createRemoveHandler — 모두 빈 결과(상관 키 반향, 상태 불변)', () => {
  it.each<[string, readonly ObjectInstance[]]>([
    ['착용품 없음', [SPARE]],
    ['저주품만 착용', [CURSED_HELMET, SPARE]],
  ])('%s이면 error{rule_rejected} 하나이고 상태·마킹·관찰이 없다', (_label, inventory) => {
    const h = setupItemHandler({ inventory })
    const before = h.registry.get(ACTOR_ID)?.inventory

    const events = normalizeHandlerEvents(createRemoveHandler(h.deps)(ALL, ACTOR))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: NOTHING_WORN_MESSAGE, correlationId: 'c1' },
    ])
    expect(h.registry.get(ACTOR_ID)?.inventory).toBe(before)
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('빈 결과는 전투상태를 재조립하지 않는다', () => {
    const { registerSpy, events } = runSeeded(ALL, { inventory: [CURSED_HELMET, SPARE] })

    expect(events).toEqual(rejected(NOTHING_WORN_MESSAGE))
    expect(registerSpy).toHaveBeenCalledTimes(0)
  })
})

describe('createRemoveHandler — 은신 해제 엔트리', () => {
  const HIDDEN = { character: { hidden: { until: NOW + 10 } } }

  it('단일 성공 뒤 같은 엔트리가 hidden null이면서 벗긴 문서가 미착용이다', () => {
    const { registry, deps, marks } = run(BY_NAME, HIDDEN)

    const after = registry.get(ACTOR_ID)
    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(after?.character.hidden).toBeNull()
    expect(after?.inventory[2]).toMatchObject({ _id: BODY_ID, equipped: false, slot: null })
    expect(marks).toEqual([['objectDirty', BODY_ID]])
  })

  it('저주 거부 뒤에도 hidden이 null이다', () => {
    const { registry, events, marks } = run(CURSED_BY_NAME, { ...CURSED_SETUP, ...HIDDEN })

    expect(events).toEqual(rejected(CURSED_MESSAGE))
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(marks).toEqual([])
  })

  it('모두 성공 뒤 같은 엔트리가 hidden null이면서 벗긴 문서가 미착용이다', () => {
    const { registry, deps } = run(ALL, HIDDEN)

    const after = registry.get(ACTOR_ID)
    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(after?.character.hidden).toBeNull()
    expect(after?.inventory[0]).toMatchObject({ _id: LEGS_ID, equipped: false, slot: null })
    expect(after?.inventory[2]).toMatchObject({ _id: BODY_ID, equipped: false, slot: null })
  })

  it('모두 빈 결과 뒤에도 hidden이 null이다', () => {
    const { registry, events, marks } = run(ALL, { inventory: [SPARE], ...HIDDEN })

    expect(events).toEqual(rejected(NOTHING_WORN_MESSAGE))
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(marks).toEqual([])
  })
})

describe('createRemoveHandler — 지목·조립 방어선', () => {
  it('지목 필드가 없으면(스키마 우회) bad_payload(상관 키 반향)이고 은신을 풀지 않는다', () => {
    const command = { type: 'item:remove', id: 'c1' } as ClientCommand
    const { events, deps, marks } = run(command)

    expect(events).toEqual([
      { type: 'error', code: 'bad_payload', message: BAD_PAYLOAD_MESSAGE, correlationId: 'c1' },
    ])
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(marks).toEqual([])
  })

  it('라이브 미등록 행위자는 internal(상관 키 반향)이다', () => {
    const { events } = run(ALL, { registered: false })

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c1' }),
    ])
  })

  it('item:remove가 아닌 명령은 처리하지 않는다', () => {
    const h = setupItemHandler()

    expect(createRemoveHandler(h.deps)({ type: 'inventory:list' }, ACTOR)).toBeUndefined()
  })
})
