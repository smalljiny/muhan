import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { STAT_UPGRADE_TEXT, serverEventSchema, statUpgradeTargetSchema } from 'shared'
import { judgeStatUpgrade } from '../../progression/statUpgrade.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import {
  NOW,
  NO_SIDE_EFFECTS,
  makeActor,
  setup,
  sideEffectCounts,
  upgradeCommand,
} from './statUpgrade.testutil.js'

/**
 * 향상 핸들러 property(스펙 §3.10) — 임의 캐릭터·대상에서 거부면 부수효과 0회, 통과면 register·마킹 각 1회이고
 * 마킹 문서가 register 문서와 같다.
 */

// 성공 문구(notice·congrats)만 뺀다. 문구 표에 새 키가 생기면 아래 길이 단언이 깨지므로 거부로 볼지 정한다.
const REJECT_TEXTS: readonly string[] = Object.entries(STAT_UPGRADE_TEXT)
  .filter(([key]) => key !== 'notice' && key !== 'congrats')
  .map(([, text]) => text)

const statArb = fc.integer({ min: 3, max: 50 })
const caseArb = fc.record({
  // 초인 비중을 높여 통과 갈래가 충분히 나오게 한다.
  cls: fc.oneof({ weight: 4, arbitrary: fc.constant(10) }, fc.integer({ min: 1, max: 12 })),
  experience: fc.oneof(
    fc.integer({ min: 0, max: 200_000_000 }),
    fc.integer({ min: 100_900_000, max: 103_000_000 }),
  ),
  gold: fc.integer({ min: 0, max: 200_000_000 }),
  stats: fc.tuple(statArb, statArb, statArb, statArb, statArb),
  hpMaxBonus: fc.option(fc.integer({ min: 0, max: 1500 }), { nil: undefined }),
  mpMaxBonus: fc.option(fc.integer({ min: 0, max: 1700 }), { nil: undefined }),
  target: fc.option(fc.constantFrom(...statUpgradeTargetSchema.options), { nil: undefined }),
  combat: fc.option(
    fc.record({
      hpCurrent: fc.integer({ min: -20, max: 800 }),
      mpCurrent: fc.integer({ min: 0, max: 600 }),
    }),
    { nil: undefined },
  ),
  roll: fc.integer({ min: 0, max: 1 }),
})

describe('향상 핸들러 property', () => {
  it('거부 문구는 아홉 개다', () => {
    expect(REJECT_TEXTS).toHaveLength(9)
  })

  it('거부는 상태를 바꾸지 않고, 통과는 register·마킹이 1회이며 같은 문서다', () => {
    let accepted = 0
    let rejected = 0
    fc.assert(
      fc.property(caseArb, ({ cls, target, combat, roll, hpMaxBonus, mpMaxBonus, ...rest }) => {
        const character = makeActor({
          ...rest,
          class: cls,
          ...(hpMaxBonus === undefined ? {} : { hpMaxBonus }),
          ...(mpMaxBonus === undefined ? {} : { mpMaxBonus }),
        })
        const h = setup({ character, roll, ...(combat === undefined ? {} : { combat }) })

        const events = h.run(upgradeCommand(target))

        for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
        if (!judgeStatUpgrade(character, target, NOW).ok) {
          rejected++
          expect(events).toHaveLength(1)
          const [event] = events
          if (event?.type !== 'error') throw new Error('거부 응답이 error가 아니다')
          expect(event.code).toBe('rule_rejected')
          expect(REJECT_TEXTS).toContain(event.message)
          expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
          expect(h.current()).toBe(character)
          return
        }
        accepted++
        expect(sideEffectCounts(h)).toMatchObject({
          combatRegister: combat === undefined ? 0 : 1,
          register: 1,
          mark: 1,
          announce: 1,
        })
        const marked = h.markCharacterDirty.mock.calls[0]?.[1]
        if (marked === undefined) throw new Error('마킹된 문서가 없다')
        expect(marked).toBe(h.liveRegister.mock.calls[0]?.[0].character)
        expect(events[2]).toEqual(characterStatsEvent(marked, NOW))
      }),
      { numRuns: 500 },
    )
    // 한쪽 갈래만 도는 공허한 property를 막는다.
    expect(accepted).toBeGreaterThan(0)
    expect(rejected).toBeGreaterThan(0)
  })
})
