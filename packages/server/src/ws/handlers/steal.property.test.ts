import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { ObjectInstance, ServerEvent } from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { MMALES } from '../../world/hexFlags.js'
import { RNOKIL } from '../../world/moveGates.js'
import { flagsHex, makeItem, roomFlags } from '../../world/roomFixtures.testutil.js'
import {
  ACTOR_ID,
  CORRELATION_ID,
  CREATURE_NAME,
  VICTIM_ID,
  VICTIM_NAME,
  hidden,
  makeDrunk,
  runHandler,
  setupPeekSteal,
} from './peekSteal.testutil.js'
import { createStealHandler } from './steal.js'

/**
 * 훔쳐 물건 보존 property(기준 문서 엿봐·훔쳐 검증, PS8) — 임의 클래스·레벨·민첩·성향(PCHAOS)·방 RNOKIL·대상 종류·굴림에서:
 *
 * - (a) 사람 대상: 성공이면 두 사람 소지품 id 합집합·총 개수가 이동 전과 같고(복제 없음) 그 물건 하나만 owner가
 *   행위자로 바뀐다. 아니면 두 엔트리 `inventory`가 참조까지 그대로다(command6.c:854-858).
 * - (b) 몬스터 대상: 성공이면 몬스터 소지품 −1·행위자 +1(새 항목 하나), 실패·거부면 몬스터 소지품 길이 불변.
 * - (c) 응답 이벤트가 모두 `serverEventSchema`를 통과한다(`runHandler`가 단언).
 * - (d) rng 호출 수 ≤ 1(command6.c:852 — LT_PLYKL `mrand(7,10)`은 옮기지 않는다, PS8).
 */

const NAMES = ['장검', '사과', '방패'] as const

const scenarioArb = fc.record({
  // 도둑·DM과 성향 PCHAOS·비RNOKIL 쪽으로 기울여 성공 갈래를 충분히 밟는다.
  cls: fc.oneof(fc.constantFrom(8, 12), fc.integer({ min: 0, max: 12 })),
  level: fc.integer({ min: 1, max: 64 }),
  dex: fc.integer({ min: 0, max: 63 }),
  actorChaos: fc.constantFrom(true, true, false),
  actorHidden: fc.boolean(),
  victimChaos: fc.constantFrom(true, true, false),
  victimLevel: fc.integer({ min: 1, max: 64 }),
  victimClass: fc.integer({ min: 0, max: 12 }),
  noKillRoom: fc.constantFrom(false, false, true),
  victimKind: fc.constantFrom('player', 'creature'),
  victimItems: fc.integer({ min: 0, max: 3 }),
  equipFirst: fc.boolean(),
  actorItems: fc.integer({ min: 0, max: 2 }),
  pick: fc.constantFrom<string>(...NAMES, '없는물건'),
  roll: fc.integer({ min: 1, max: 100 }),
})

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never

function victimObjects(s: Scenario): ObjectInstance[] {
  return NAMES.slice(0, s.victimItems).map((name, i) =>
    makeObjectInstance({
      _id: `v-${i}`,
      name,
      owner: { type: 'character', id: VICTIM_ID },
      ...(i === 0 && s.equipFirst ? { equipped: true, slot: 1 } : {}),
    }),
  )
}

function actorObjects(s: Scenario): ObjectInstance[] {
  return Array.from({ length: s.actorItems }, (_, i) =>
    makeObjectInstance({ _id: `a-${i}`, name: `잡동사니${i}` }),
  )
}

function setup(s: Scenario) {
  const creature = makeDrunk({
    flags: flagsHex(MMALES),
    level: s.victimLevel,
    class: s.victimClass,
    inventory: NAMES.slice(0, s.victimItems).map((name, i) => makeItem(`it-${i}`, name)),
  })
  const h = setupPeekSteal({
    actor: {
      class: s.cls,
      level: s.level,
      stats: [10, s.dex, 12, 10, 14],
      chaos: s.actorChaos,
      ...(s.actorHidden ? hidden : {}),
    },
    actorInventory: actorObjects(s),
    victim: { level: s.victimLevel, class: s.victimClass, chaos: s.victimChaos },
    victimInventory: s.victimKind === 'player' ? victimObjects(s) : [],
    creatures: s.victimKind === 'creature' ? [creature] : [],
    ...(s.noKillRoom ? { roomFlags: roomFlags(RNOKIL) } : {}),
    rolls: [s.roll],
  })
  const victim = s.victimKind === 'player' ? VICTIM_NAME : CREATURE_NAME
  const steal = () =>
    runHandler(createStealHandler(h.deps), {
      type: 'world:steal',
      target: s.pick,
      victim,
      id: CORRELATION_ID,
    })
  return { ...h, creature, steal }
}

const isStolen = (events: readonly ServerEvent[]): boolean =>
  events.some((event) => event.type === 'world:stole' && event.outcome === 'stolen')

const ids = (objects: readonly ObjectInstance[]): string[] => objects.map((o) => o._id).sort()

describe('steal — 물건 보존 property', () => {
  it('사람 대상은 성공이면 owner 하나만 바뀌고, 아니면 두 소지품이 참조까지 그대로다', () => {
    fc.assert(
      fc.property(
        scenarioArb.map((s) => ({ ...s, victimKind: 'player' as const })),
        (s) => {
          const h = setup(s)
          const actorBefore = h.liveOf(ACTOR_ID)?.inventory ?? []
          const victimBefore = h.liveOf(VICTIM_ID)?.inventory ?? []

          const events = h.steal()

          const actorAfter = h.liveOf(ACTOR_ID)?.inventory ?? []
          const victimAfter = h.liveOf(VICTIM_ID)?.inventory ?? []
          expect(h.rng.mock.calls.length).toBeLessThanOrEqual(1)
          if (!isStolen(events)) {
            expect(actorAfter).toBe(actorBefore)
            expect(victimAfter).toBe(victimBefore)
            return
          }
          expect(ids([...actorAfter, ...victimAfter])).toEqual(
            ids([...actorBefore, ...victimBefore]),
          )
          expect(actorAfter.length + victimAfter.length).toBe(
            actorBefore.length + victimBefore.length,
          )
          const moved = actorAfter.filter((o) => !actorBefore.some((b) => b._id === o._id))
          expect(moved).toHaveLength(1)
          expect(moved[0]?.owner).toEqual({ type: 'character', id: ACTOR_ID })
          expect(victimAfter).toEqual(victimBefore.filter((o) => o._id !== moved[0]?._id))
          expect(h.markObjectDirty).toHaveBeenCalledTimes(1)
        },
      ),
      { numRuns: 300 },
    )
  })

  it('몬스터 대상은 성공이면 몬스터 −1·행위자 +1, 아니면 몬스터 소지품 길이가 그대로다', () => {
    fc.assert(
      fc.property(
        scenarioArb.map((s) => ({ ...s, victimKind: 'creature' as const })),
        (s) => {
          const h = setup(s)
          const creatureBefore = h.creature.inventory.length
          const actorBefore = h.liveOf(ACTOR_ID)?.inventory ?? []

          const events = h.steal()

          const actorAfter = h.liveOf(ACTOR_ID)?.inventory ?? []
          expect(h.rng.mock.calls.length).toBeLessThanOrEqual(1)
          if (!isStolen(events)) {
            expect(h.creature.inventory).toHaveLength(creatureBefore)
            expect(actorAfter).toBe(actorBefore)
            return
          }
          expect(h.creature.inventory).toHaveLength(creatureBefore - 1)
          expect(actorAfter).toHaveLength(actorBefore.length + 1)
          const added = actorAfter.filter((o) => !actorBefore.includes(o))
          expect(added).toHaveLength(1)
          expect(added[0]?.owner).toEqual({ type: 'character', id: ACTOR_ID })
        },
      ),
      { numRuns: 300 },
    )
  })
})
