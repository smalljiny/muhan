import { describe, it, expect } from 'vitest'
import type { ClientCommand, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR, BODY, HEAD } from '../../items/taxonomy.js'
import { OGOODO } from '../../items/flags.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { normalizeHandlerEvents } from '../router.js'
import { BAD_PAYLOAD_MESSAGE } from '../serverEvent.js'
import { toInventoryItemView } from '../inventoryView.js'
import { createWearHandler } from './wear.js'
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
 * item:wear 핸들러(단일 착용) — 판정 결과(착용·거부·소각·튕김)를 보고 소지품 교체·저장 마킹·전투상태 재조립·
 * 관찰자 통지·본인 반환을 한다(스펙 §3.2 본인 반환 순서 표, D5·D6·D12·D13·D17). 게이트 행 자체는
 * `items/wear.codes.test.ts`, 지목은 `items/equip.wear.test.ts`가 고정한다.
 */

const ARMOR_ID = '650000000000000000000c01'
const SPARE_ID = '650000000000000000000c02'
const HELMET_ID = '650000000000000000000c03'

/** 기준 갑옷 — 시드 캐릭터(FIGHTER·레벨 7·성향 1)로 모든 게이트를 통과한다(armor 3 → check_ac 6 < 30 → 레벨 면제). */
function armor(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: ARMOR_ID,
    name: '갑옷',
    keys: ['갑옷'],
    type: ARMOR,
    wearflag: BODY,
    armor: 3,
    shotsmax: 10,
    shotscur: 10,
    ...overrides,
  })
}

/** 앞 자리 소지품 — 위치 불변을 보기 위한 미착용 물건. */
function spare(): ObjectInstance {
  return makeObjectInstance({ _id: SPARE_ID, name: '사과', keys: ['사과'] })
}

const BY_NAME: ClientCommand = { type: 'item:wear', target: '갑옷', id: 'c1' }
const WORN = armor({ equipped: true, slot: BODY - 1 })
const BURNING = { inventory: [spare(), armor({ shotsmax: 1002 })] }
const BOUNCING = {
  inventory: [spare(), armor({ flags: F_SET(NO_FLAGS, OGOODO) })],
  character: { alignment: -100 },
}

function run(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [spare(), armor()], ...options })
  const events = normalizeHandlerEvents(createWearHandler(h.deps)(command, ACTOR))
  return { ...h, events }
}

/** 명령 실행 전에 전투상태를 등록하고 재조립 spy를 받는다. */
function runSeeded(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: [spare(), armor()], ...options })
  const registerSpy = h.seedCombatState()
  const events = normalizeHandlerEvents(createWearHandler(h.deps)(command, ACTOR))
  return { ...h, events, registerSpy }
}

function rejected(message: string) {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId: 'c1' }]
}

describe('createWearHandler — 착용 성공', () => {
  it('본인에게 inventory:updated → item:equipped{wear, 이름, wearflag}를 돌려준다', () => {
    const { events } = run(BY_NAME)

    expect(events).toEqual([
      { type: 'inventory:updated', items: [toInventoryItemView(WORN)] },
      { type: 'item:equipped', action: 'wear', items: ['갑옷'], wearflag: BODY },
    ])
  })

  it('소지품 위치를 바꾸지 않고 같은 자리 문서를 착용 상태로 바꾼다', () => {
    const { registry } = run(BY_NAME)

    expect(registry.get(ACTOR_ID)?.inventory).toEqual([spare(), WORN])
  })

  it('objectDirty만 1회 마킹한다(캐릭터 마킹 없음)', () => {
    const { marks } = run(BY_NAME)

    expect(marks).toEqual([['objectDirty', ARMOR_ID]])
  })

  it('관찰자는 item:observed{wear, wearflag}만 받는다(world:room 없음)', () => {
    const { sendToRoom } = run(BY_NAME)

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([
      {
        type: 'item:observed',
        actor: { characterId: ACTOR_ID, name: '무한도사' },
        action: 'wear',
        itemNames: ['갑옷'],
        containerName: null,
        amount: null,
        wearflag: BODY,
      },
    ])
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('objectId로 지목해도 같은 결과다', () => {
    const { events } = run({ type: 'item:wear', objectId: ARMOR_ID, id: 'c1' })

    expect(events[1]).toEqual({
      type: 'item:equipped',
      action: 'wear',
      items: ['갑옷'],
      wearflag: BODY,
    })
  })

  it('등록 전투상태를 한 번 재조립하고 새 armor가 착용품을 반영한다', () => {
    const { registerSpy, registry, deps } = runSeeded(BY_NAME)
    const after = registry.get(ACTOR_ID)
    if (after === undefined) throw new Error('행위자 미등록')
    const expected = assemblePlayerCombatState(after, composeCharacterFlags(after.character, NOW))

    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(registerSpy.mock.calls[0]?.[0].armor).toBe(expected.armor)
    expect(deps.combatRegistry.get(ACTOR_ID)?.armor).toBe(expected.armor)
    const unworn = assemblePlayerCombatState({ ...after, inventory: [spare(), armor()] }, NO_FLAGS)
    expect(expected.armor).not.toBe(unworn.armor)
  })
})

describe('createWearHandler — 소각', () => {
  it('본인에게 inventory:removed → item:burned{wear}를 돌려주고 관찰 통지는 없다', () => {
    const { events, sendToRoom } = run(BY_NAME, BURNING)

    expect(events).toEqual([
      { type: 'inventory:removed', ids: [ARMOR_ID] },
      { type: 'item:burned', action: 'wear', itemName: '갑옷' },
    ])
    expect(sendToRoom).not.toHaveBeenCalled()
  })

  it('소지품에서 빼고 objectDeleted만 1회 마킹한다', () => {
    const { registry, marks } = run(BY_NAME, BURNING)

    expect(registry.get(ACTOR_ID)?.inventory).toEqual([spare()])
    expect(marks).toEqual([['objectDeleted', ARMOR_ID]])
  })

  it('전투상태를 재조립하지 않는다', () => {
    const { registerSpy } = runSeeded(BY_NAME, BURNING)

    expect(registerSpy).toHaveBeenCalledTimes(0)
  })
})

describe('createWearHandler — 성향 튕김(D6)', () => {
  it('본인에게 item:bounced{wear}만 돌려주고 관찰자는 item:observed{bounce}를 받는다', () => {
    const { events, sendToRoom } = run(BY_NAME, BOUNCING)

    expect(events).toEqual([{ type: 'item:bounced', action: 'wear', itemName: '갑옷' }])
    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([
      {
        type: 'item:observed',
        actor: { characterId: ACTOR_ID, name: '무한도사' },
        action: 'bounce',
        itemNames: ['갑옷'],
        containerName: null,
        amount: null,
        wearflag: null,
      },
    ])
  })

  it('아이템은 소지품에 그대로 남고 마킹이 없다(상태 불변)', () => {
    const { registry, marks } = run(BY_NAME, BOUNCING)

    expect(registry.get(ACTOR_ID)?.inventory).toEqual(BOUNCING.inventory)
    expect(marks).toEqual([])
  })

  it('전투상태를 재조립하지 않는다', () => {
    const { registerSpy } = runSeeded(BY_NAME, BOUNCING)

    expect(registerSpy).toHaveBeenCalledTimes(0)
  })
})

describe('createWearHandler — 투명 행위자 관찰 통지(#259)', () => {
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

describe('createWearHandler — 규칙 거부(상관 키 반향, 상태 불변)', () => {
  const helmet = makeObjectInstance({
    _id: HELMET_ID,
    name: '투구',
    type: ARMOR,
    wearflag: HEAD,
    equipped: true,
    slot: HEAD - 1,
  })

  it.each<[string, ClientCommand, ItemHandlerSetupOptions, string]>([
    [
      'not-wearable(wearflag 0)',
      BY_NAME,
      { inventory: [spare(), armor({ wearflag: 0 })] },
      '갑옷은(는) 입는 물건이 아닙니다.',
    ],
    [
      'not-wearable(범위 밖 wearflag 21)',
      BY_NAME,
      { inventory: [spare(), armor({ wearflag: 21 })] },
      '갑옷은(는) 입는 물건이 아닙니다.',
    ],
    [
      'occupied-head(점유물 보간)',
      BY_NAME,
      { inventory: [helmet, spare(), armor({ wearflag: HEAD })] },
      '당신은 이미 투구을(를) 머리에 쓰고 있습니다.',
    ],
    [
      'not-found-name(입력 보간)',
      { type: 'item:wear', target: '방패', id: 'c1' },
      {},
      '당신은 방패을(를) 가지고 있지 않습니다.',
    ],
    [
      'not-found-id',
      { type: 'item:wear', objectId: 'nope', id: 'c1' },
      {},
      '당신은 그것을 가지고 있지 않습니다.',
    ],
  ])(
    '%s는 error{rule_rejected} 하나이고 상태·마킹·관찰이 없다',
    (_label, command, options, message) => {
      const h = setupItemHandler({ inventory: [spare(), armor()], ...options })
      const before = h.registry.get(ACTOR_ID)?.inventory

      const events = normalizeHandlerEvents(createWearHandler(h.deps)(command, ACTOR))

      expect(events).toEqual(rejected(message))
      expect(h.registry.get(ACTOR_ID)?.inventory).toBe(before)
      expect(h.marks).toEqual([])
      expect(h.sendToRoom).not.toHaveBeenCalled()
    },
  )

  it('거부는 전투상태를 재조립하지 않는다', () => {
    const { registerSpy, events } = runSeeded({ type: 'item:wear', target: '방패', id: 'c1' })

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 방패을(를) 가지고 있지 않습니다.',
        correlationId: 'c1',
      },
    ])
    expect(registerSpy).toHaveBeenCalledTimes(0)
  })

  it('id 없는 명령의 거부에는 correlationId 키가 없다', () => {
    const { events } = run({ type: 'item:wear', target: '방패' })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(events[0]).not.toHaveProperty('correlationId')
  })
})

describe('createWearHandler — 은신 해제 엔트리', () => {
  const HIDDEN = { character: { hidden: { until: NOW + 10 } } }

  it('성공 뒤 같은 엔트리가 hidden null이면서 대상이 착용 상태다', () => {
    const { registry, deps, marks } = run(BY_NAME, HIDDEN)

    const after = registry.get(ACTOR_ID)
    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(after?.character.hidden).toBeNull()
    expect(after?.inventory[1]).toMatchObject({ _id: ARMOR_ID, equipped: true, slot: BODY - 1 })
    expect(marks).toEqual([['objectDirty', ARMOR_ID]])
  })

  it('소각 뒤 hidden이 null이다', () => {
    const { registry, marks } = run(BY_NAME, { ...BURNING, ...HIDDEN })

    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(marks).toEqual([['objectDeleted', ARMOR_ID]])
  })

  it('규칙 거부 뒤에도 hidden이 null이다', () => {
    const { registry, events, marks } = run({ type: 'item:wear', target: '방패', id: 'c1' }, HIDDEN)

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신은 방패을(를) 가지고 있지 않습니다.',
        correlationId: 'c1',
      },
    ])
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(marks).toEqual([])
  })
})

describe('createWearHandler — 지목·조립 방어선', () => {
  it('지목 필드가 없으면(스키마 우회) bad_payload(상관 키 반향)이고 은신을 풀지 않는다', () => {
    const command = { type: 'item:wear', id: 'c1' } as ClientCommand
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

  it('item:wear가 아닌 명령은 처리하지 않는다', () => {
    const h = setupItemHandler()

    expect(createWearHandler(h.deps)({ type: 'inventory:list' }, ACTOR)).toBeUndefined()
  })
})
