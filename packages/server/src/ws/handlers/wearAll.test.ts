import { describe, it, expect } from 'vitest'
import type { ClientCommand, ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR, BODY, HEAD } from '../../items/taxonomy.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { normalizeHandlerEvents } from '../router.js'
import { toInventoryItemView } from '../inventoryView.js'
import { createWearHandler } from './wear.js'
import {
  ACTOR,
  ACTOR_ID,
  NOW,
  OBSERVER_ID,
  receivedBy,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * item:wear{all:true} 핸들러(`모두` 착용) — `planWearAll` 계획을 보고 소지품 교체·저장 마킹·전투상태 재조립·
 * 관찰자 통지·본인 반환을 한다(스펙 §3.2 본인 반환 순서 표, D12·D13·D19). 건너뛰기 규칙 자체는
 * `items/equip.wearAll.test.ts`가 고정한다.
 */

const HELMET_ID = '650000000000000000000b01'
const SPARE_ID = '650000000000000000000b02'
const OVER_AC_ID = '650000000000000000000b03'
const BODY_ID = '650000000000000000000b04'
const BROKEN_FLAG_ID = '650000000000000000000b05'

/** 미착용 방어구 — 기본값이면 모든 건너뛰기 규칙을 통과한다. */
function armorPiece(
  id: string,
  name: string,
  wearflag: number,
  overrides: Partial<ObjectInstance> = {},
) {
  return makeObjectInstance({
    _id: id,
    name,
    keys: [name],
    type: ARMOR,
    wearflag,
    armor: 3,
    shotsmax: 10,
    shotscur: 10,
    ...overrides,
  })
}

// HEAD armor 3 → check_ac 15(< 30 → 0), BODY armor 3 → 6(→ 0)이라 레벨 1도 입는다.
const HELMET = armorPiece(HELMET_ID, '투구', HEAD)
const SPARE = makeObjectInstance({ _id: SPARE_ID, name: '사과', keys: ['사과'] })
// BODY armor 76 → check_ac 152: 단일 착용이면 소각 대상이지만 `모두`는 건너뛴다(갑옷보다 앞에 둔다).
const OVER_AC = armorPiece(OVER_AC_ID, '무거운갑옷', BODY, { armor: 76 })
const BODY_ARMOR = armorPiece(BODY_ID, '갑옷', BODY)
// 착용 슬롯 범위 밖 wearflag — 건너뛴다.
const OUT_OF_RANGE = armorPiece(BROKEN_FLAG_ID, '이상한옷', 21)

const BASE_INVENTORY = [HELMET, SPARE, OVER_AC, BODY_ARMOR, OUT_OF_RANGE]
const NOTHING_INVENTORY = [SPARE, OVER_AC, OUT_OF_RANGE]

const ALL: ClientCommand = { type: 'item:wear', all: true, id: 'c1' }
const NOTHING_MESSAGE = '당신은 입을 물건을 가지고 있지 않습니다.'

function equipped(doc: ObjectInstance, slot: number): ObjectInstance {
  return { ...doc, equipped: true, slot }
}

function run(options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: BASE_INVENTORY, ...options })
  const events = normalizeHandlerEvents(createWearHandler(h.deps)(ALL, ACTOR))
  return { ...h, events }
}

/** 명령 실행 전에 전투상태를 등록하고 재조립 spy를 받는다. */
function runSeeded(options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler({ inventory: BASE_INVENTORY, ...options })
  const registerSpy = h.seedCombatState()
  const events = normalizeHandlerEvents(createWearHandler(h.deps)(ALL, ACTOR))
  return { ...h, events, registerSpy }
}

describe('createWearHandler — 모두 착용 성공', () => {
  it('본인에게 inventory:updated{입은 것 전부} → item:equipped{wear, 이름 목록, wearflag:null}을 돌려준다', () => {
    const { events } = run()

    expect(events).toEqual([
      {
        type: 'inventory:updated',
        items: [equipped(HELMET, HEAD - 1), equipped(BODY_ARMOR, BODY - 1)].map(
          toInventoryItemView,
        ),
      },
      { type: 'item:equipped', action: 'wear', items: ['투구', '갑옷'], wearflag: null },
    ])
  })

  it('관찰자는 item:observed{wear, 이름 목록, wearflag:null}을 한 번 받는다', () => {
    const { sendToRoom } = run()

    expect(receivedBy(sendToRoom, OBSERVER_ID)).toEqual([
      {
        type: 'item:observed',
        actor: { characterId: ACTOR_ID, name: '무한도사' },
        action: 'wear',
        itemNames: ['투구', '갑옷'],
        containerName: null,
        amount: null,
        wearflag: null,
      },
    ])
    expect(receivedBy(sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('objectDirty를 소지품 순서로 입은 개수만큼 마킹한다(캐릭터 마킹 없음)', () => {
    const { marks } = run()

    expect(marks).toEqual([
      ['objectDirty', HELMET_ID],
      ['objectDirty', BODY_ID],
    ])
  })

  it('소각 대상·범위 밖 후보·비방어구는 그대로 남고 입은 문서는 같은 자리에서 바뀐다', () => {
    const { registry } = run()

    expect(registry.get(ACTOR_ID)?.inventory).toEqual([
      equipped(HELMET, HEAD - 1),
      SPARE,
      OVER_AC,
      equipped(BODY_ARMOR, BODY - 1),
      OUT_OF_RANGE,
    ])
  })
})

describe('createWearHandler — 모두 착용 빈 결과(상관 키 반향, 상태 불변)', () => {
  it('입을 게 없으면 error{rule_rejected} 하나이고 상태·마킹·관찰이 없다', () => {
    const h = setupItemHandler({ inventory: NOTHING_INVENTORY })
    const before = h.registry.get(ACTOR_ID)?.inventory

    const events = normalizeHandlerEvents(createWearHandler(h.deps)(ALL, ACTOR))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: NOTHING_MESSAGE, correlationId: 'c1' },
    ])
    expect(h.registry.get(ACTOR_ID)?.inventory).toBe(before)
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('createWearHandler — 모두 착용 재조립 횟수', () => {
  it('둘 이상 입어도 전투상태를 한 번만 재조립하고 새 armor가 입은 것 전부를 반영한다', () => {
    const { registerSpy, registry } = runSeeded()
    const after = registry.get(ACTOR_ID)
    if (after === undefined) throw new Error('행위자 미등록')
    const expected = assemblePlayerCombatState(after, composeCharacterFlags(after.character, NOW))
    const before = assemblePlayerCombatState({ ...after, inventory: BASE_INVENTORY }, NO_FLAGS)
    const helmetOnly = assemblePlayerCombatState(
      { ...after, inventory: [equipped(HELMET, HEAD - 1)] },
      NO_FLAGS,
    )

    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(registerSpy.mock.calls[0]?.[0].armor).toBe(expected.armor)
    expect(expected.armor).not.toBe(before.armor)
    expect(expected.armor).not.toBe(helmetOnly.armor)
  })

  it('빈 결과는 전투상태를 재조립하지 않는다', () => {
    const { registerSpy, events } = runSeeded({ inventory: NOTHING_INVENTORY })

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: NOTHING_MESSAGE, correlationId: 'c1' },
    ])
    expect(registerSpy).toHaveBeenCalledTimes(0)
  })
})

describe('createWearHandler — 모두 착용 은신 해제 엔트리', () => {
  const HIDDEN = { character: { hidden: { until: NOW + 10 } } }

  it('성공 뒤 같은 엔트리가 hidden null이면서 입은 문서들이 equipped:true다', () => {
    const { registry, deps } = run(HIDDEN)

    const after = registry.get(ACTOR_ID)
    expect(deps.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    expect(after?.character.hidden).toBeNull()
    expect(after?.inventory[0]).toMatchObject({ _id: HELMET_ID, equipped: true, slot: HEAD - 1 })
    expect(after?.inventory[3]).toMatchObject({ _id: BODY_ID, equipped: true, slot: BODY - 1 })
  })

  it('빈 결과 뒤에도 hidden이 null이다', () => {
    const { registry, events, marks } = run({ inventory: NOTHING_INVENTORY, ...HIDDEN })

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: NOTHING_MESSAGE, correlationId: 'c1' },
    ])
    expect(registry.get(ACTOR_ID)?.character.hidden).toBeNull()
    expect(marks).toEqual([])
  })
})
