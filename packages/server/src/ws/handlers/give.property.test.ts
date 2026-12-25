import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import {
  clientCommandSchema,
  type ClientCommand,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { ownedDocArb } from '../../items/itemArbitraries.testutil.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { resolveRoomCreature } from '../../world/roomTargetResolvers.js'
import type { ChannelPort } from '../channelPort.js'
import type { PermissionPort } from '../permissionPort.js'
import { createCommandRegistry, dispatch } from '../router.js'
import {
  CREATURE_NAME,
  GIVER_NAME,
  RECIPIENT_ID,
  RECIPIENT_NAME,
  setupGive,
} from './give.testutil.js'
import { ACTOR, ACTOR_ID } from './itemHandler.testutil.js'

/**
 * 줘 핸들러 보존 property(스펙 §3.8) — 임의 두 인벤·금화·명령을 라우터로 디스패치한다.
 *
 * - 성공: 두 엔트리 물건 `_id` 합집합이 같고 옮긴 물건만 소유자가 받는 사람으로 바뀐다. 금화 합(주는 사람 +
 *   받는 사람 + 같은 방 몬스터)이 같다.
 * - 거부: 두 엔트리가 참조까지 그대로다(행위자는 은신 상태가 아니라 은신 해제도 엔트리를 바꾸지 않는다).
 * - `clientCommandSchema`를 통과한 명령은 `error{bad_payload}`를 받지 않는다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const CREATURE_ID = 'cr-1'

/**
 * 줄 수 있는 물건 — 임의 물건은 거의 모두 임무 번호나 막는 플래그가 있고 이름으로 찾을 수도 없어, 그대로 두면
 * 물건을 건네는 갈래를 밟지 않는다. 내용물도 같은 값으로 바꾼다.
 */
const PLAIN = { questnum: 0, flags: '0000000000000000', weight: 1 } as const
const giveableDocArb = fc
  .tuple(ownedDocArb, fc.constantFrom('사과', '작은 사과', '검'))
  .map(([doc, name]) => ({
    ...doc,
    ...PLAIN,
    name,
    contains: doc.contains.map((inner) => ({ ...inner, ...PLAIN, contains: [] })),
  }))

/** `_id`가 겹치지 않는 두 인벤 — 앞 몫은 주는 사람, 뒤 몫은 받는 사람 소유다. */
const inventoriesArb = fc
  .tuple(
    fc.uniqueArray(fc.oneof(ownedDocArb, { weight: 3, arbitrary: giveableDocArb }), {
      selector: (doc) => doc._id,
      maxLength: 8,
    }),
    fc.integer({ min: 1, max: 8 }),
  )
  .map(([docs, cut]) => ({
    giver: docs
      .slice(0, cut)
      .map((doc): ObjectInstance => ({ ...doc, owner: { type: 'character', id: ACTOR_ID } })),
    recipient: docs
      .slice(cut)
      .map((doc): ObjectInstance => ({ ...doc, owner: { type: 'character', id: RECIPIENT_ID } })),
  }))

/**
 * 받는 쪽 이름 — 받는 사람·본인·몬스터·없는 이름과 그 접두. 고르게 뽑으면 성공하는 시나리오가 2%쯤이라 표본에
 * 하나도 없을 수 있으므로, 받는 사람을 자주 뽑는다.
 */
const recipientArb: Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: fc.constant(RECIPIENT_NAME) },
  fc.constantFrom(RECIPIENT_NAME, GIVER_NAME, CREATURE_NAME, '구경꾼', '없는이'),
  fc.constantFrom(RECIPIENT_NAME, GIVER_NAME, CREATURE_NAME).map((name) => name.slice(0, 1)),
  fc.string({ minLength: 1, maxLength: 6 }),
)

/** 서수 — 둘째부터는 대개 대상이 없어 거부되므로 없는 쪽을 자주 뽑는다. */
const ordinalArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant(undefined) },
  fc.integer({ min: 1, max: 3 }),
)

const goldArb = fc.oneof(
  fc.integer({ min: 0, max: 1_000_000 }),
  fc.integer({ min: Number.MAX_SAFE_INTEGER - 1000, max: Number.MAX_SAFE_INTEGER }),
)

/** 스키마를 통과한 명령만 남긴다 — 선택 필드가 `undefined`면 키를 뺀다. */
function parsed(raw: Record<string, unknown>): ClientCommand | undefined {
  const clean = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined))
  const result = clientCommandSchema.safeParse(clean)
  return result.success ? result.data : undefined
}

/** 물건 지목 — 주는 사람 소지품 이름(또는 접두) 하나, 아니면 임의 문자열. */
function giveCommandArb(names: readonly string[]): Arbitrary<ClientCommand | undefined> {
  const named = names.filter((name) => name.length > 0)
  const targetArb =
    named.length === 0
      ? fc.string({ minLength: 1, maxLength: 6 })
      : fc.oneof(
          { weight: 4, arbitrary: fc.constantFrom(...named) },
          fc.constantFrom(...named).map((name) => name.slice(0, 1)),
          fc.string({ minLength: 1, maxLength: 6 }),
        )
  return fc
    .record({
      target: targetArb,
      ordinal: ordinalArb,
      recipient: recipientArb,
      recipientOrdinal: ordinalArb,
      id: fc.option(fc.string({ maxLength: 4 }), { nil: undefined }),
    })
    .map((fields) => parsed({ type: 'item:give', ...fields }))
}

const giveGoldCommandArb: Arbitrary<ClientCommand | undefined> = fc
  .record({
    amount: fc.oneof(
      fc.integer({ min: 1, max: 2_000_000 }),
      fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
    ),
    recipient: recipientArb,
    recipientOrdinal: ordinalArb,
    id: fc.option(fc.string({ maxLength: 4 }), { nil: undefined }),
  })
  .map((fields) => parsed({ type: 'item:giveGold', ...fields }))

const scenarioArb = fc
  .record({
    inventories: inventoriesArb,
    giverGold: goldArb,
    recipientGold: goldArb,
    creatureGold: goldArb,
    withCreature: fc.boolean(),
  })
  .chain((base) =>
    fc
      .oneof(giveCommandArb(base.inventories.giver.map((doc) => doc.name)), giveGoldCommandArb)
      .map((command) => ({ ...base, command })),
  )
  .filter(
    (scenario): scenario is typeof scenario & { command: ClientCommand } =>
      scenario.command !== undefined,
  )

type Scenario = typeof scenarioArb extends Arbitrary<infer T> ? T : never

/** 시나리오 한 건을 라우터(실 등록)로 디스패치한다. 몬스터는 실 리졸버로 찾는다. */
function runScenario(scenario: Scenario) {
  const h = setupGive({
    character: { gold: scenario.giverGold },
    inventory: scenario.inventories.giver,
    recipient: { gold: scenario.recipientGold },
    recipientInventory: scenario.inventories.recipient,
  })
  const creature = makeCreature(CREATURE_ID, CREATURE_NAME, { gold: scenario.creatureGold })
  if (scenario.withCreature) h.room.creatures.push(creature)
  const registry = createCommandRegistry(channelPort, {
    give: { ...h.deps, resolveRoomCreature },
  })
  const before = { giver: h.registry.get(ACTOR_ID), recipient: h.registry.get(RECIPIENT_ID) }
  // MAX_SAFE_INTEGER 근처 금화 셋의 합은 2^53을 넘으므로 BigInt로 더한다(부동소수 반올림 방지).
  const goldSum = (): bigint =>
    BigInt(h.registry.get(ACTOR_ID)?.character.gold ?? 0) +
    BigInt(h.registry.get(RECIPIENT_ID)?.character.gold ?? 0) +
    BigInt(scenario.withCreature ? creature.gold : 0)
  const goldBefore = goldSum()
  const result = dispatch(registry, scenario.command, ACTOR, permission)
  return { h, before, goldBefore, goldAfter: goldSum(), events: result.events }
}

const isError = (event: ServerEvent): boolean => event.type === 'error'

const idsOf = (inventory: readonly ObjectInstance[] | undefined): string[] =>
  (inventory ?? []).map((doc) => doc._id).sort()

describe('줘 핸들러 보존 property', () => {
  it('성공이면 물건 _id 합집합·금화 합이 같고 옮긴 물건만 소유자가 바뀐다, 거부면 두 엔트리가 그대로다', () => {
    const successes = { 'item:give': 0, 'item:giveGold': 0 }
    let rejections = 0
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { h, before, goldBefore, goldAfter, events } = runScenario(scenario)
        const giver = h.registry.get(ACTOR_ID)
        const recipient = h.registry.get(RECIPIENT_ID)

        expect(goldAfter).toBe(goldBefore)

        if (events.some(isError)) {
          rejections += 1
          expect(giver).toBe(before.giver)
          expect(recipient).toBe(before.recipient)
          return
        }
        const { type } = scenario.command
        if (type === 'item:give' || type === 'item:giveGold') successes[type] += 1
        expect([...idsOf(giver?.inventory), ...idsOf(recipient?.inventory)].sort()).toEqual(
          [...idsOf(before.giver?.inventory), ...idsOf(before.recipient?.inventory)].sort(),
        )
        const removed = events.find((event) => event.type === 'inventory:removed')
        const movedIds = removed?.type === 'inventory:removed' ? removed.ids : []
        if (scenario.command.type === 'item:give') expect(movedIds).toHaveLength(1)
        else expect(movedIds).toEqual([])

        const beforeDocs = new Map(
          [...(before.giver?.inventory ?? []), ...(before.recipient?.inventory ?? [])].map(
            (doc) => [doc._id, doc],
          ),
        )
        for (const doc of recipient?.inventory ?? []) {
          if (movedIds.includes(doc._id)) {
            expect(doc.owner).toEqual({ type: 'character', id: RECIPIENT_ID })
            expect(idsOf(before.giver?.inventory)).toContain(doc._id)
          } else {
            expect(doc).toBe(beforeDocs.get(doc._id))
          }
        }
        for (const doc of giver?.inventory ?? []) {
          expect(movedIds).not.toContain(doc._id)
          expect(doc).toBe(beforeDocs.get(doc._id))
        }
      }),
      { numRuns: 300 },
    )
    // 생성기가 물건·금화의 성공과 거부를 모두 밟는지 — 한쪽만 돌면 property가 공허하다.
    expect(successes['item:give']).toBeGreaterThan(0)
    expect(successes['item:giveGold']).toBeGreaterThan(0)
    expect(rejections).toBeGreaterThan(0)
  })

  it('clientCommandSchema를 통과한 item:give·item:giveGold는 error{bad_payload}를 받지 않는다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { events } = runScenario(scenario)
        expect(events).not.toContainEqual(expect.objectContaining({ code: 'bad_payload' }))
      }),
      { numRuns: 300 },
    )
  })
})
