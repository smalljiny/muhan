import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import {
  evaluateGoDepartureGates,
  evaluateGoDestinationGates,
  GO_DEPARTURE_GATES,
  GO_DESTINATION_GATES,
} from './goGates.js'
import { MDINVI, MPGUAR, PFAMIL, PFLYSP, PINVIS, PSILNC } from './hexFlags.js'
import {
  capacityGate,
  closedGate,
  combatGate,
  danglingGate,
  evaluateDepartureGates,
  evaluateDestinationGates,
  familyGate,
  familyOnlyGate,
  flightGate,
  genderGate,
  guardGate,
  levelGate,
  lockedGate,
  marriageGate,
  nakedGate,
  RFAMIL,
  RONEPL,
  RONFML,
  RONMAR,
  RTHREE,
  RTWOPL,
  silenceGate,
  timeGate,
  XDAYON,
  XFEMAL,
  XFLYSP,
  XMALES,
  XNAKED,
  XNGHTO,
  XPGUAR,
  type MoveGateInput,
  type MoveGateResult,
} from './moveGates.js'
import { XCLOSD, XLOCKD } from './door.js'
import { exitFlags, flagsHex, makeCreature, makeExit, makeRoom } from './roomFixtures.testutil.js'

/**
 * `go` 게이트가 `move` 게이트와 판정이 같은지(D7 — 판정식 한 벌) 임의 입력으로 고정한다.
 * 문구만 다르고 ok 값은 항상 같아야 한다.
 */

const NUM_RUNS = { numRuns: 2000 }

// 같은 이름의 move 게이트 함수. go 배열의 name으로 짝을 찾는다.
const MOVE_GATE_BY_NAME: Readonly<Record<string, (input: MoveGateInput) => MoveGateResult>> = {
  dangling: danglingGate,
  침묵: silenceGate,
  전투: combatGate,
  XLOCKD: lockedGate,
  XCLOSD: closedGate,
  비행: flightGate,
  시간: timeGate,
  경비: guardGate,
  무소지: nakedGate,
  성별: genderGate,
  레벨: levelGate,
  정원: capacityGate,
  패거리: familyGate,
  패거리전용: familyOnlyGate,
  결혼: marriageGate,
}

// 비트 목록에서 임의 부분집합을 고른다.
const bitsOf = (bits: readonly number[]) => fc.subarray([...bits])

const EXIT_BITS = [XLOCKD, XCLOSD, XFLYSP, XNGHTO, XDAYON, XPGUAR, XNAKED, XFEMAL, XMALES]
const ACTOR_BITS = [PSILNC, PFLYSP, PINVIS, PFAMIL]
const ROOM_BITS = [RONEPL, RTWOPL, RTHREE, RFAMIL, RONFML, RONMAR]

const creatureArb: fc.Arbitrary<CreatureInstance> = fc
  .record({
    name: fc.constantFrom('문지기', '경비병', '토끼', '파수꾼'),
    bits: bitsOf([MPGUAR, MDINVI]),
    enemy: fc.boolean(),
  })
  .map(({ name, bits, enemy }) =>
    makeCreature(`m-${name}`, name, {
      flags: flagsHex(...bits),
      enemies: enemy ? ['me'] : [],
    }),
  )

const targetRoomArb: fc.Arbitrary<RoomNode | undefined> = fc.option(
  fc
    .record({
      bits: bitsOf(ROOM_BITS),
      lolevel: fc.integer({ min: 0, max: 30 }),
      hilevel: fc.integer({ min: 0, max: 30 }),
      special: fc.integer({ min: 0, max: 3 }),
      occupantCount: fc.integer({ min: 0, max: 4 }),
    })
    .map(({ bits, lolevel, hilevel, special, occupantCount }) =>
      makeRoom({
        roomId: 2,
        flags: exitFlags(...bits),
        lolevel,
        hilevel,
        special,
        occupants: new Set(Array.from({ length: occupantCount }, (_, i) => `c${i}`)),
      }),
    ),
  { nil: undefined },
)

const inputArb: fc.Arbitrary<MoveGateInput> = fc
  .record({
    exitBits: bitsOf(EXIT_BITS),
    creatures: fc.array(creatureArb, { maxLength: 4 }),
    targetRoom: targetRoomArb,
    level: fc.integer({ min: 1, max: 30 }),
    cls: fc.integer({ min: 0, max: 12 }),
    actorBits: bitsOf(ACTOR_BITS),
    gender: fc.constantFrom(1, 2, undefined),
    carriedWeight: fc.integer({ min: 0, max: 3 }),
    familyId: fc.integer({ min: 0, max: 3 }),
    currentHour: fc.integer({ min: 0, max: 23 }),
  })
  .map((r) => ({
    exit: makeExit('문', exitFlags(...r.exitBits)),
    sourceRoom: makeRoom({ creatures: r.creatures }),
    targetRoom: r.targetRoom,
    actor: {
      characterId: 'me',
      level: r.level,
      class: r.cls,
      flags: flagsHex(...r.actorBits),
      gender: r.gender,
      carriedWeight: r.carriedWeight,
      familyId: r.familyId,
      houseId: 0,
      isInvitedTo: () => false,
    },
    currentHour: r.currentHour,
  }))

describe('go 게이트 판정 동치', () => {
  it('출발 측 전체 판정이 move와 같다', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        expect(evaluateGoDepartureGates(input).ok).toBe(evaluateDepartureGates(input).ok)
      }),
      NUM_RUNS,
    )
  })

  it('목적지 측 전체 판정이 move와 같다', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        expect(evaluateGoDestinationGates(input).ok).toBe(evaluateDestinationGates(input).ok)
      }),
      NUM_RUNS,
    )
  })

  it('이름이 같은 go·move 게이트는 개별 판정이 같다', () => {
    const gates = [...GO_DEPARTURE_GATES, ...GO_DESTINATION_GATES]
    expect(gates.map((g) => g.name).sort()).toEqual(Object.keys(MOVE_GATE_BY_NAME).sort())
    fc.assert(
      fc.property(inputArb, (input) => {
        for (const gate of gates) {
          const moveGate = MOVE_GATE_BY_NAME[gate.name]
          expect(moveGate).toBeDefined()
          expect(gate.evaluate(input).ok).toBe(moveGate!(input).ok)
        }
      }),
      NUM_RUNS,
    )
  })

  it('경비가 거부하면 go 문구는 move 문구에 마침표를 더한 것이다', () => {
    const goGuard = GO_DEPARTURE_GATES.find((g) => g.name === '경비')
    expect(goGuard).toBeDefined()
    fc.assert(
      fc.property(inputArb, (input) => {
        const move = guardGate(input)
        const go = goGuard!.evaluate(input)
        expect(go.ok).toBe(move.ok)
        if (!move.ok && !go.ok) expect(go.reason).toBe(`${move.reason}.`)
      }),
      NUM_RUNS,
    )
  })
})
