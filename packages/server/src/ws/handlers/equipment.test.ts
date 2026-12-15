import { describe, it, expect } from 'vitest'
import { serverEventSchema, type ClientCommand, type ObjectInstance } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { toInventoryItemViews } from '../inventoryView.js'
import { createEquipmentHandler } from './equipment.js'
import {
  ACTOR,
  ACTOR_ID,
  NOW,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * equipment:list 핸들러 — 오라클 `equipment`(command3.c:606-631) 순서로 착용 없음 → 실명을 판정하고, 통과하면
 * 소지품 전체를 `inventory:snapshot{reason:'equipment'}`로 돌려준다(스펙 §3.2·D14). 조회라 상태·저장 마킹·관찰 전송·
 * 전투상태 재조립이 없고 은신도 풀지 않는다. 문구 전수는 `equipMessages.test.ts`가 고정한다.
 */

const LIST: ClientCommand = { type: 'equipment:list', id: 'c1' }
const LIST_NO_ID: ClientCommand = { type: 'equipment:list' }

const NOTHING_WORN = '당신은 걸치고 있는게 아무것도 없습니다.'
const BLIND = '당신은 아무것도 볼수가 없습니다. 당신은 눈이 멀어 있습니다.'

const BLINDED = { statusEffects: { blind: { until: NOW + 10 } } }
const HIDDEN = { hidden: { until: NOW + 10 } }

function helmet(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: '650000000000000000000e11',
    name: '투구',
    equipped: true,
    slot: 6,
    ...overrides,
  })
}

function apple(): ObjectInstance {
  return makeObjectInstance({ _id: '650000000000000000000e12', name: '사과' })
}

/** 전투상태를 등록한 뒤 명령을 실행한다 — 재조립 호출 횟수 단언용 spy를 함께 돌려준다. */
function runSeeded(command: ClientCommand, options: ItemHandlerSetupOptions = {}) {
  const h = setupItemHandler(options)
  const registerSpy = h.seedCombatState()
  const before = h.registry.get(ACTOR_ID)
  const events = normalizeHandlerEvents(createEquipmentHandler(h.deps)(command, ACTOR))
  return { ...h, registerSpy, before, events }
}

/** 조회는 상태·저장 마킹·관찰 전송·은신 해제·재조립이 모두 없다. */
function expectNoSideEffects(run: ReturnType<typeof runSeeded>) {
  expect(run.registry.get(ACTOR_ID)).toBe(run.before)
  expect(run.marks).toEqual([])
  expect(run.sendToRoom).not.toHaveBeenCalled()
  expect(run.deps.releaseStealth).not.toHaveBeenCalled()
  expect(run.registerSpy).toHaveBeenCalledTimes(0)
}

describe('createEquipmentHandler — 성공', () => {
  it('착용품이 있으면 소지품 전체(착용·미착용)를 inventory:snapshot{equipment} 하나로 돌려준다', () => {
    const inventory = [apple(), helmet()]
    const run = runSeeded(LIST, { inventory })

    expect(run.events).toEqual([
      { type: 'inventory:snapshot', reason: 'equipment', items: toInventoryItemViews(inventory) },
    ])
    expect(serverEventSchema.safeParse(run.events[0]).success).toBe(true)
    expect(run.events[0]).not.toHaveProperty('correlationId')
    expectNoSideEffects(run)
  })

  it('은신 중이어도 풀지 않고 hidden이 그대로다(D14)', () => {
    const run = runSeeded(LIST, { inventory: [helmet()], character: HIDDEN })

    expect(run.events.map((event) => event.type)).toEqual(['inventory:snapshot'])
    expect(run.registry.get(ACTOR_ID)?.character.hidden).toEqual(HIDDEN.hidden)
    expectNoSideEffects(run)
  })
})

describe('createEquipmentHandler — 거부', () => {
  it('착용품이 없으면 착용 없음 문구로 거부하고 상관 키를 반향한다', () => {
    const run = runSeeded(LIST, { inventory: [apple()] })

    expect(run.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: NOTHING_WORN, correlationId: 'c1' },
    ])
    expectNoSideEffects(run)
  })

  it('실명이어도 착용품이 없으면 착용 없음 문구가 먼저다(command3.c:617-626 순서)', () => {
    const run = runSeeded(LIST, { inventory: [], character: BLINDED })

    expect(run.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: NOTHING_WORN, correlationId: 'c1' },
    ])
    expectNoSideEffects(run)
  })

  it('equipped인데 slot이 무효면 착용품으로 세지 않는다', () => {
    const run = runSeeded(LIST, { inventory: [helmet({ slot: null })] })

    expect(run.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: NOTHING_WORN, correlationId: 'c1' },
    ])
    expectNoSideEffects(run)
  })

  it('착용품이 있고 PBLIND면 실명 문구로 거부하고 상관 키를 반향한다', () => {
    const run = runSeeded(LIST, { inventory: [helmet()], character: BLINDED })

    expect(run.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: BLIND, correlationId: 'c1' },
    ])
    expectNoSideEffects(run)
  })

  it('실명이 만료됐으면(until < now) 거부하지 않는다', () => {
    const expired = { statusEffects: { blind: { until: NOW - 1 } } }
    const run = runSeeded(LIST, { inventory: [helmet()], character: expired })

    expect(run.events.map((event) => event.type)).toEqual(['inventory:snapshot'])
  })

  it('은신 중 거부에서도 은신을 풀지 않는다(D14)', () => {
    const run = runSeeded(LIST, { inventory: [], character: HIDDEN })

    expect(run.events.map((event) => event.type)).toEqual(['error'])
    expect(run.registry.get(ACTOR_ID)?.character.hidden).toEqual(HIDDEN.hidden)
    expectNoSideEffects(run)
  })

  it('id 없는 명령의 거부에는 correlationId 키가 없다', () => {
    const run = runSeeded(LIST_NO_ID, { inventory: [] })

    expect(run.events).toEqual([{ type: 'error', code: 'rule_rejected', message: NOTHING_WORN }])
    expect(run.events[0]).not.toHaveProperty('correlationId')
  })
})

describe('createEquipmentHandler — 재조립 호출 횟수(장비 행)', () => {
  it.each([
    ['성공', { inventory: [helmet()] }, 'inventory:snapshot'],
    ['착용 없음', { inventory: [apple()] }, 'error'],
    ['실명', { inventory: [helmet()], character: BLINDED }, 'error'],
  ] as const)('%s 경로는 등록 전투상태를 다시 조립하지 않는다', (_path, options, eventType) => {
    const run = runSeeded(LIST, options)

    expect(run.events.map((event) => event.type)).toEqual([eventType])
    expect(run.registerSpy).toHaveBeenCalledTimes(0)
  })
})

describe('createEquipmentHandler — 조립 오류·narrow', () => {
  it('라이브 미등록 행위자는 error{internal}에 상관 키를 반향한다', () => {
    const h = setupItemHandler({ registered: false })

    const events = normalizeHandlerEvents(createEquipmentHandler(h.deps)(LIST, ACTOR))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'c1' })
    expect(h.deps.releaseStealth).not.toHaveBeenCalled()
  })

  it('다른 type 명령에는 undefined를 돌려준다(defensive narrow)', () => {
    const h = setupItemHandler()

    expect(createEquipmentHandler(h.deps)({ type: 'inventory:list' }, ACTOR)).toBeUndefined()
  })
})
