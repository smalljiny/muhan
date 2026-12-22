import fc from 'fast-check'
import {
  clampVital,
  resolveEffectiveHpMax,
  SPELL_CATALOG,
  SPELL_NO,
  type TalkActorAction,
} from 'shared'
import { describe, expect, it, vi } from 'vitest'
import { DM } from '../../combat/constants.js'
import { APOLOGY_EXEMPT, TALK_CAST_SPELLS } from '../../talk/monsterCast.js'
import { MDINVI, MINVIS } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { NOW } from './attack.testutil.js'
import { monster, player, PLAYER_ID, setupTalkCast, spellNoOf } from './talkCast.testutil.js'

/** 대화 주문 실행기의 불변식 — 임의 주문·도력·직업·습득·가시성·적 목록(monster-talk-cast §3.2·§3.5). */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const TALK_SPELL_NAMES = SPELL_CATALOG.filter(({ spellNo }) => TALK_CAST_SPELLS.has(spellNo)).map(
  ({ koreanName }) => koreanName,
)
const INERT_NAMES = ['귀환', '없는주문']

const scenarioArb = fc.record({
  spellName: fc.oneof(
    { weight: 9, arbitrary: fc.constantFrom(...TALK_SPELL_NAMES) },
    { weight: 1, arbitrary: fc.constantFrom(...INERT_NAMES) },
  ),
  mp: fc.integer({ min: 0, max: 60 }),
  cls: fc.integer({ min: 0, max: DM }),
  // 대상 주문만 모르는 경우도 만들려고 나머지 주문의 비트를 세운다.
  knowsSpell: fc.boolean(),
  others: fc.subarray(TALK_SPELL_NAMES),
  creatureFlags: fc.subarray([MDINVI, MINVIS]).map((bits) => flagsHex(...bits)),
  invisible: fc.boolean(),
  enemies: fc.subarray([PLAYER_ID, 'char-9']),
  hpCurrent: fc.integer({ min: 1, max: 80 }),
  highRoll: fc.boolean(),
})

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never

function run(scenario: Scenario) {
  const { spellName, mp, cls, hpCurrent, highRoll, invisible } = scenario
  const inCatalog = SPELL_CATALOG.some(({ koreanName }) => koreanName === spellName)
  const others = scenario.others.filter((name) => name !== spellName)
  const creature = monster(scenario.knowsSpell && inCatalog ? [spellName, ...others] : others, {
    mpcur: mp,
    class: cls,
    flags: scenario.creatureFlags,
    enemies: [...scenario.enemies],
  })
  const buffs = invisible ? { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } } : {}
  const h = setupTalkCast({
    creature,
    character: player({ hpCurrent, buffs }),
    rng: (min, max) => (highRoll ? max : min),
  })
  const creatureBefore = structuredClone(creature)
  const observe = () => structuredClone({ character: h.characterOf(), state: h.stateOf() })
  const before = observe()
  const outcome = h.cast(spellName)
  return { h, creature, creatureBefore, before, after: observe(), outcome }
}

type Observed = ReturnType<typeof run>['before']

/** 시전 결과의 갈래가 말한 변화가 실제로 대상에 남았는지 확인한다. */
function expectReflected(
  result: Extract<TalkActorAction, { kind: 'cast' }>['result'],
  before: Observed,
  after: Observed,
): void {
  switch (result.kind) {
    case 'light':
      expect(after).toEqual(before)
      return
    case 'buff':
      expect(after.character.buffs).not.toEqual(before.character.buffs)
      return
    case 'debuff':
      if (result.effect === 'fear') {
        expect(after.character.statusEffects?.fear).toBeDefined()
        expect(before.character.statusEffects?.fear).toBeUndefined()
      } else {
        expect(after.state.nextAttackAt).toBeGreaterThan(before.state.nextAttackAt)
      }
      return
    case 'offensive':
      expect(after.state.hpCurrent).toBe(before.state.hpCurrent - result.damage)
      if (!result.died) expect(after.character.hpCurrent).toBe(after.state.hpCurrent)
      return
    case 'support': {
      const { effect } = result
      expect(after.character.hpCurrent).toBe(after.state.hpCurrent)
      if (effect.kind !== 'heal') return
      const hpMax = resolveEffectiveHpMax(before.character, NOW)
      const healed = clampVital(before.state.hpCurrent + effect.amount, hpMax)
      expect(after.state.hpCurrent).toBe(healed)
    }
  }
}

/** 저항하지 않은 축지법인가 — 이동을 응답 뒤로 미루는 유일한 지원 주문이다(D14). */
function isTeleported(actor: TalkActorAction | undefined): boolean {
  if (actor?.kind !== 'cast' || actor.result.kind !== 'support') return false
  const { effect } = actor.result
  return effect.kind === 'teleport' && !effect.resisted
}

describe('executeTalkCast — property', () => {
  it('도력이 그대로이고 면제·거부·미실행이 아닐 때만 사과한다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { creature, outcome } = run(scenario)
        const { spellName, mp } = scenario
        const inert = INERT_NAMES.includes(spellName)
        const refused = outcome.actor?.kind === 'castRefused'
        const silent = inert || refused || APOLOGY_EXEMPT.has(spellNoOf(spellName))
        const expected = creature.mpcur === mp && !silent
        expect(outcome.actor?.kind === 'castApology').toBe(expected)
      }),
    )
  })

  it('관찰자 행동은 시전이 성립했을 때만 있고, 그때 대상이 주문 갈래대로 바뀐다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { before, after, outcome } = run(scenario)
        const { actor, seen } = outcome
        expect(seen !== undefined).toBe(actor?.kind === 'cast')
        if (actor?.kind !== 'cast') {
          expect(after).toEqual(before)
          return
        }
        expectReflected(actor.result, before, after)
      }),
    )
  })

  it('몬스터는 도력만 줄고 적 목록·플래그·그 밖의 필드는 그대로다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { creature, creatureBefore } = run(scenario)
        expect(creature.mpcur).toBeLessThanOrEqual(creatureBefore.mpcur)
        expect(creature).toEqual({ ...creatureBefore, mpcur: creature.mpcur })
      }),
    )
  })

  it('사망 seam은 afterResponse 전에 부르지 않고, afterResponse는 HP < 1이거나 저항하지 않은 축지법일 때만 있다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { h, outcome } = run(scenario)
        expect(h.firePlayerDeath).not.toHaveBeenCalled()
        expect(outcome.afterResponse !== undefined).toBe(
          h.stateOf().hpCurrent < 1 || isTeleported(outcome.actor),
        )
      }),
    )
  })
})
