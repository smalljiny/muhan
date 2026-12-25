import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { SELF_BUFF_SKILLS, StatIndex, effectiveStatsAt, type Character, type StatKey } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { effectiveStatFromFlags } from './selfBuffModifiers.js'

/**
 * 자기 강화의 두 투영 경로 대조(skill-exec-followups 스펙 §3.4) — 시각으로 읽는 `effectiveStatsAt`과
 * 합성 flags를 읽는 `effectiveStatFromFlags`가 다섯 능력치 모두 같은 값을 낸다.
 *
 * 두 경로가 함께 틀리는 것은 이 테스트가 잡지 못한다. 가산 값과 기술별 비트는 `selfBuffProjection.test.ts`가,
 * 비트 번호는 `magic/buffEffects.selfBuff.test.ts`가 고정한다. 능력치 가산이 없는 살기충전의 비트도 여기서는
 * 드러나지 않는다.
 */

const STAT_KEYS = Object.keys(StatIndex) as StatKey[]

const tickArb = fc.integer({ min: 0, max: 1_000_000 })

const statArb = fc.integer({ min: 0, max: 127 })
const statsArb: fc.Arbitrary<Character['stats']> = fc.tuple(
  statArb,
  statArb,
  statArb,
  statArb,
  statArb,
)

/** 기술 한 개의 엔트리 — `until: null` 또는 숫자. 숫자는 임의 값과 경계 둘레(`now - 2`..`now + 2`)다. */
function entryArb(now: number) {
  const nearNowArb = fc.integer({ min: -2, max: 2 }).map((offset) => now + offset)
  return fc.record({
    until: fc.oneof(fc.constant(null), tickArb, nearNowArb),
    readyAt: tickArb,
  })
}

/** 키가 빠진 것이 "엔트리 없음"이고, `undefined`는 `selfBuffs` 자체가 없는 문서다. */
function selfBuffsArb(now: number) {
  const shape = {
    haste: entryArb(now),
    pray: entryArb(now),
    power: entryArb(now),
    accurate: entryArb(now),
    meditate: entryArb(now),
  } satisfies Record<(typeof SELF_BUFF_SKILLS)[number], unknown>
  return fc.option(fc.record(shape, { requiredKeys: [] }), { nil: undefined })
}

// `now - 2`가 음수가 되지 않게 2부터 뽑는다(`until`은 0 이상).
const caseArb = fc.integer({ min: 2, max: 1_000_000 }).chain((now) =>
  fc.record({
    now: fc.constant(now),
    stats: statsArb,
    selfBuffs: selfBuffsArb(now),
  }),
)

describe('자기 강화 두 투영 경로 — property', () => {
  it('effectiveStatsAt의 다섯 값이 합성 flags로 읽은 다섯 값과 같다', () => {
    fc.assert(
      fc.property(caseArb, ({ now, stats, selfBuffs }) => {
        const character = makeCharacter({ stats, ...(selfBuffs && { selfBuffs }) })
        const flags = composeCharacterFlags(character, now)

        const fromFlags: Character['stats'] = [...character.stats]
        for (const stat of STAT_KEYS) {
          const index = StatIndex[stat]
          fromFlags[index] = effectiveStatFromFlags(character.stats[index], stat, flags)
        }

        expect(effectiveStatsAt(character, now)).toEqual(fromFlags)
      }),
    )
  })
})
