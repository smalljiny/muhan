import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import type { ClientCommand, ObjectInstance } from 'shared'
import { ownedDocArb } from '../../items/itemArbitraries.testutil.js'
import { makeObjectTemplate, makeTemplateIndex } from '../../items/objectFixtures.testutil.js'
import type { ObjectTemplateIndex } from '../../items/objectTemplate.js'
import { ARMOR } from '../../items/taxonomy.js'
import { NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import { ACTOR_ID } from './itemHandler.testutil.js'
import { NEW_OBJECT_ID, setupTrade, trader, TRADER_NAME } from './trade.testutil.js'

/**
 * 교환 핸들러 아이템 보존 property(스펙 §3.10) — 임의 소지품·`carry`·템플릿·지목.
 *
 * - 거부·오류: 라이브 엔트리가 참조까지 그대로고 register·마킹이 0회다.
 * - 성공: 새 소지품 = 이전 − 내놓은 1건 + (보상 0|1건). 다른 항목은 참조·순서가 그대로고 `_id`가 겹치지 않는다.
 *   마킹은 register → 보상 upsert(최대 1회) → 내놓은 툼스톤(1회)뿐이라 캐릭터 문서 마킹이 없다.
 */

const NAMES = ['산삼', '이빨', '증표'] as const
const nameArb = fc.constantFrom(...NAMES)

const templatesArb: Arbitrary<ObjectTemplateIndex> = fc
  .uniqueArray(
    fc.record({
      objnum: fc.integer({ min: 1, max: 8 }),
      name: nameArb,
      questnum: fc.constantFrom(0, 0, 0, 5),
      // 99는 저장 스키마의 type 상한을 넘는다 — 보상이면 소유 문서 변환이 실패한다.
      type: fc.constantFrom(5, 5, 5, 99),
    }),
    { selector: (t) => t.objnum, minLength: 3, maxLength: 8 },
  )
  .map((list) => makeTemplateIndex(list.map((t) => makeObjectTemplate(t))))

const inventoryArb: Arbitrary<ObjectInstance[]> = fc.uniqueArray(
  fc
    .tuple(ownedDocArb, nameArb, fc.boolean())
    .filter(([doc]) => doc._id !== NEW_OBJECT_ID)
    .map(([doc, name, plain]): ObjectInstance => ({
      ...doc,
      name,
      keys: [],
      type: ARMOR,
      owner: { type: 'character', id: ACTOR_ID },
      // 절반은 미착용·플래그 없음·새것으로 두어 앞쪽 거부를 지나게 한다(성공은 successArb가 강제한다).
      ...(plain
        ? { equipped: false, slot: null, flags: NO_FLAGS, shotscur: 100, shotsmax: 100 }
        : {}),
    })),
  { selector: (doc) => doc._id, maxLength: 6 },
)

const scenarioArb = fc.record({
  inventory: inventoryArb,
  templates: templatesArb,
  carry: fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 5, maxLength: 10 }),
  isTrader: fc.constantFrom(true, true, true, false),
  target: nameArb,
  ordinal: fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined }),
})

type Scenario = typeof scenarioArb extends Arbitrary<infer T> ? T : never

/** 반드시 성공하는 입력 — 새것 산삼 하나를 더하고 원하는 칸·보상 칸(0이면 줄 것 없음)을 맞춘다. */
const successArb: Arbitrary<Scenario> = fc
  .tuple(scenarioArb, ownedDocArb, fc.constantFrom(0, 21))
  .filter(([s, doc]) => [NEW_OBJECT_ID, ...s.inventory.map((o) => o._id)].indexOf(doc._id) === -1)
  .map(([s, doc, reward]) => ({
    ...s,
    inventory: [
      {
        ...doc,
        name: '산삼',
        keys: [],
        type: ARMOR,
        equipped: false,
        slot: null,
        flags: NO_FLAGS,
        shotscur: 100,
        shotsmax: 100,
      },
      ...s.inventory,
    ],
    templates: makeTemplateIndex([
      makeObjectTemplate({ objnum: 20, name: '산삼' }),
      makeObjectTemplate({ objnum: 21, name: '증표' }),
    ]),
    carry: [20, 0, 0, 0, 0, reward],
    isTrader: true,
    target: '산삼',
    ordinal: 1,
  }))

function runScenario(s: Scenario) {
  const creature = trader({ carry: s.carry, ...(s.isTrader ? {} : { flags: NO_FLAGS }) })
  const h = setupTrade({
    inventory: s.inventory,
    creatures: [creature],
    templates: s.templates,
    // 5번을 이미 완료한 인물 — 임무 보상이 섞여도 거부라 일반 교환의 보존 법칙만 본다.
    character: { completedQuests: [5] },
  })
  const before = h.registry.get(ACTOR_ID)
  const command: ClientCommand = {
    type: 'item:trade',
    target: s.target,
    trader: TRADER_NAME,
    id: 't1',
    ...(s.ordinal === undefined ? {} : { ordinal: s.ordinal }),
  }
  const events = h.fire(command)
  const after = h.registry.get(ACTOR_ID)
  if (before === undefined || after === undefined) throw new Error('행위자 엔트리가 없다')
  return { h, before, after, events, traded: events.at(-1)?.type === 'item:traded' }
}

function expectConserved(run: ReturnType<typeof runScenario>): void {
  const { h, before, after, events, traded } = run
  if (!traded) {
    expect(events).toHaveLength(1)
    expect(events[0]?.type).toBe('error')
    expect(after).toBe(before)
    expect(h.calls).toEqual([])
    expect(h.marks).toEqual([])
    return
  }

  const removed = events[0]
  if (removed?.type !== 'inventory:removed') throw new Error('첫 응답이 inventory:removed가 아니다')
  expect(removed.ids).toHaveLength(1)
  const offeredId = removed.ids[0]
  const offered = before.inventory.find((o) => o._id === offeredId)
  expect(offered).toMatchObject({ equipped: false })

  // 남은 항목은 참조와 상대 순서가 그대로다.
  const kept = before.inventory.filter((o) => o !== offered)
  const keptAfter = after.inventory.filter((o) => o._id !== NEW_OBJECT_ID)
  expect(keptAfter).toHaveLength(kept.length)
  keptAfter.forEach((o, i) => expect(o).toBe(kept[i]))

  const ids = after.inventory.map((o) => o._id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(after.character).toBe(before.character)

  const reward = after.inventory.find((o) => o._id === NEW_OBJECT_ID)
  const added = events.find((e) => e.type === 'inventory:added')
  expect(events).toHaveLength(reward === undefined ? 2 : 3)
  expect(events.at(-1)).toMatchObject({ itemName: offered?.name, rewardName: reward?.name ?? null })
  expect(added === undefined).toBe(reward === undefined)
  if (reward !== undefined) {
    expect(added).toMatchObject({ item: { id: NEW_OBJECT_ID }, index: ids.indexOf(NEW_OBJECT_ID) })
    expect(h.markObjectDirty.mock.calls[0]?.[0]).toBe(reward)
  }
  expect(h.calls).toEqual([
    `register:${ACTOR_ID}`,
    ...(reward === undefined ? [] : [`objectDirty:${NEW_OBJECT_ID}`]),
    `objectDeleted:${offeredId}`,
  ])
  // marks는 캐릭터 마킹도 기록한다 — 아이템 마킹 말고는 없어야 한다.
  expect(h.marks).toHaveLength(h.calls.length - 1)
}

describe('createTradeHandler — 아이템 보존·마킹 순서 property', () => {
  it('임의 소지품·carry·템플릿·지목에서 거부면 그대로, 성공이면 하나를 내고 0|1개를 받는다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        expectConserved(runScenario(s))
      }),
    )
  })

  it('일치하는 새것을 내면 반드시 성공하고 보존 법칙을 지킨다', () => {
    fc.assert(
      fc.property(successArb, (s) => {
        const result = runScenario(s)
        expect(result.traded).toBe(true)
        expectConserved(result)
      }),
    )
  })
})
