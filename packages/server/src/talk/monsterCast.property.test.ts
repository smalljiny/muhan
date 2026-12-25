import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { ospellOf, SPELL_CATALOG } from 'shared'
import { DM } from '../combat/constants.js'
import type { Caster } from '../magic/caster.js'
import { MDINVI, PDMINV, PINVIS } from '../world/hexFlags.js'
import { flagsHex, roomFlags } from '../world/roomFixtures.testutil.js'
import { APOLOGY_EXEMPT, planTalkCast, shouldApologize } from './monsterCast.js'

/** 대화 주문 행동 계획의 불변식(monster-talk-cast §3.5·D3·D7) — 임의 이름·적 목록·flags·직업·MP. */

const PLAYER_ID = 'player-1'

const scenarioArb = fc.record({
  spellName: fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom(...SPELL_CATALOG.map((entry) => entry.koreanName)) },
    { weight: 1, arbitrary: fc.string({ maxLength: 6 }) },
  ),
  enemies: fc.subarray([PLAYER_ID, 'player-2', 'player-3']),
  creatureFlags: fc.subarray([MDINVI]).map((bits) => flagsHex(...bits)),
  playerFlags: fc.subarray([PINVIS, PDMINV]).map((bits) => flagsHex(...bits)),
  playerClass: fc.integer({ min: 0, max: DM }),
  playerName: fc.constantFrom('a', 'ab', '김', '홍길동'),
  casterClass: fc.integer({ min: 0, max: DM }),
  mp: fc.integer({ min: 0, max: 60 }),
  knows: fc.boolean(),
})

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never

function run(scenario: Scenario) {
  const { spellName, enemies, creatureFlags, playerFlags, playerClass, playerName } = scenario
  const caster: Caster = {
    mpCurrent: scenario.mp,
    level: 25,
    realm: [0, 0, 0, 0],
    class: scenario.casterClass,
    intBonus: 0,
    knows: () => scenario.knows,
  }
  const creature = { flags: creatureFlags, enemies }
  const player = { playerId: PLAYER_ID, playerName, playerFlags, playerClass }
  const input = { spellName, creature, caster, ...player, room: { flags: roomFlags() } }
  return { input, plan: planTalkCast(input) }
}

/** 이름으로 찾은 주문이 공격 주문인가. 미등록이면 undefined. */
function isOffensive(spellName: string): boolean | undefined {
  const entry = SPELL_CATALOG.find(({ koreanName }) => koreanName === spellName)
  return entry === undefined ? undefined : ospellOf(entry.spellNo) !== undefined
}

describe('planTalkCast — property', () => {
  it('시전자 MP와 입력 객체를 바꾸지 않는다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const before = structuredClone(scenario)
        const { input } = run(scenario)
        expect(input.caster.mpCurrent).toBe(before.mp)
        expect(input.creature).toEqual({ flags: before.creatureFlags, enemies: before.enemies })
        expect(scenario).toEqual(before)
      }),
    )
  })

  it('refused면 비공격 주문이고 플레이어가 적 목록에 있다', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { plan } = run(scenario)
        if (plan.kind !== 'refused') return
        expect(isOffensive(scenario.spellName)).toBe(false)
        expect(scenario.enemies).toContain(PLAYER_ID)
      }),
    )
  })

  it('공격 주문은 적대여도 refused가 아니다', () => {
    const offensiveArb = fc.constantFrom(
      ...SPELL_CATALOG.filter((entry) => entry.offensive).map((entry) => entry.koreanName),
    )
    fc.assert(
      fc.property(scenarioArb, offensiveArb, (scenario, spellName) => {
        const { plan } = run({ ...scenario, spellName, enemies: [PLAYER_ID] })
        expect(['execute', 'blocked', 'unported']).toContain(plan.kind)
      }),
    )
  })
})

describe('shouldApologize — property', () => {
  it('MP가 같고 면제 주문이 아닐 때만 사과한다', () => {
    const mpArb = fc.integer({ min: 0, max: 3 })
    const spellNoArb = fc.constantFrom(...SPELL_CATALOG.map((entry) => entry.spellNo))
    fc.assert(
      fc.property(spellNoArb, mpArb, mpArb, (spellNo, before, after) => {
        const expected = before === after && !APOLOGY_EXEMPT.has(spellNo)
        expect(shouldApologize(spellNo, before, after)).toBe(expected)
      }),
    )
  })
})
