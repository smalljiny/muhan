import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { combatStateOf } from './combatState.js'
import { selectFleeExit } from './flee.js'
import { MHIDDN, MINVIS } from './hexFlags.js'
import { combatGate, type MoveGateActor } from './moveGates.js'
import { flagsHex, makeCreature, makeExit, makeRoom, NO_FLAGS } from './roomFixtures.testutil.js'

/**
 * 싸움 상태와 거부의 일치 property 테스트(combat-state-notice 스펙 G2, `docs/specs/property-testing.md` 규약).
 *
 * 무작위 몬스터(적 목록, 숨음, 투명, 죽음)와 보이는 몬스터 집합에서 `fighting`은 이동의 전투 게이트가 거부하는 때,
 * 도망이 `not-fighting`이 아닌 때와 같다. 적 목록에 나를 절반쯤 넣어 두 답이 모두 나온다.
 */

const ME = 'me'
const EXIT = makeExit('동')

const ACTOR: MoveGateActor = {
  characterId: ME,
  level: 5,
  class: 4,
  flags: NO_FLAGS,
  gender: 1,
  carriedWeight: 0,
  familyId: 0,
  houseId: 0,
  isInvitedTo: () => false,
}

const creatureArb = fc.record({
  enemies: fc.subarray([ME, 'other']),
  bits: fc.subarray([MHIDDN, MINVIS]),
  hpcur: fc.constantFrom(0, 10),
  visible: fc.boolean(),
})

describe('combatStateOf — 도망과 이동의 거부 (property)', () => {
  it('fighting은 이동의 전투 게이트가 거부하는 때, 도망이 통하는 때와 같다', () => {
    fc.assert(
      fc.property(fc.array(creatureArb, { maxLength: 3 }), (specs) => {
        const room = makeRoom({
          exits: [EXIT],
          creatures: specs.map(({ enemies, bits, hpcur }, i) =>
            makeCreature(`m${i}`, '들쥐', { enemies, hpcur, flags: flagsHex(...bits) }),
          ),
        })
        const visible = new Set(specs.flatMap((spec, i) => (spec.visible ? [`m${i}`] : [])))
        const { fighting, opponentIds } = combatStateOf(room, ME, () => visible)

        const move = combatGate({
          exit: EXIT,
          sourceRoom: room,
          targetRoom: makeRoom({ roomId: 2 }),
          actor: ACTOR,
          currentHour: 12,
        })
        const flee = selectFleeExit(
          { sourceRoom: room, actor: { ...ACTOR, dexterity: 10 }, currentHour: 12 },
          () => 1,
        )
        expect(fighting).toBe(!move.ok)
        expect(fighting).toBe(flee.kind !== 'not-fighting')
        if (!fighting) expect(opponentIds).toEqual([])
      }),
    )
  })
})
