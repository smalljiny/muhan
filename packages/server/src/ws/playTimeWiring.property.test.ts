import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { resolvePropertySeed } from '../property/resolvePropertySeed.testutil.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { PLAY_TIME_ACCRUAL_INTERVAL_SEC, createPlayTimeLedger } from './playTimeWiring.js'

/**
 * 누적 원장 불변식(vote-booth-ballot 스펙 §3.11) — 원본 `interval += t - ltime`(player.c:356-358)처럼 걸음을
 * 어떻게 쪼개도 총합이 벽시계 경과와 같다. 걸음은 0~280초다: 누적 전 남는 시간이 20초 미만이라 한 번의 경과가
 * 300초 상한에 닿지 않는다.
 *
 * 비-vacuity 카운터는 docs/specs/property-testing.md 규약을 따른다. 재현은 `FC_SEED=<n>`.
 */

const RANDOM_RUNS = 200
const START_MS = 1_765_000_000_000
const STEP_MAX_MS = 280_000
const ID = 'char-1'

/** 첫 관측 뒤 걸음마다 `tick`하고 끝에 `settle`한다. */
function run(steps: readonly number[]): { total: number; ticked: number } {
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register({ character: makeCharacter({ _id: ID }), inventory: [] })
  let nowMs = START_MS
  const ledger = createPlayTimeLedger({
    liveRegistry,
    combatRegistry: createCombatRegistry(),
    markCharacterDirty: () => undefined,
    wallNowMs: () => nowMs,
    logger: {
      error: (context) => {
        throw context.err
      },
    },
  })
  const current = () => {
    const live = liveRegistry.get(ID)
    if (live === undefined) throw new Error('라이브 엔트리가 없다')
    return live.character
  }
  ledger.tick()
  for (const step of steps) {
    nowMs += step
    ledger.tick()
  }
  const ticked = current().playedSeconds ?? 0
  return { total: ledger.settle(ID, current()).playedSeconds ?? 0, ticked }
}

const forwardStep = fc.integer({ min: 0, max: STEP_MAX_MS })

describe('playTimeWiring property', () => {
  it('순방향 걸음 열의 누적 + 정산은 floor((마지막 − 첫 관측)/1000)이다', () => {
    const seed = resolvePropertySeed()
    const seen = { accrued: 0, settled: 0 }
    const examples: [number[]][] = [[[20_700, 19_300, 5_500]], [[STEP_MAX_MS, 19_999, STEP_MAX_MS]]]
    fc.assert(
      fc.property(fc.array(forwardStep, { maxLength: 30 }), (steps) => {
        const { total, ticked } = run(steps)
        const elapsedMs = steps.reduce((sum, step) => sum + step, 0)
        expect(total).toBe(Math.floor(elapsedMs / 1000))
        if (ticked >= PLAY_TIME_ACCRUAL_INTERVAL_SEC) seen.accrued += 1
        if (total > ticked) seen.settled += 1
      }),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expect(seen.accrued, `accrued seed=${seed}`).toBeGreaterThanOrEqual(1)
    expect(seen.settled, `settled seed=${seed}`).toBeGreaterThanOrEqual(1)
  })

  it('역행 걸음이 섞이면 합은 순방향 걸음 합을 넘지 않는다', () => {
    const seed = resolvePropertySeed()
    const seen = { backwardAccrued: 0 }
    const examples: [number[]][] = [[[25_000, -60_000, 40_000]]]
    const anyStep = fc.oneof(forwardStep, fc.integer({ min: -STEP_MAX_MS, max: -1 }))
    fc.assert(
      fc.property(fc.array(anyStep, { maxLength: 30 }), (steps) => {
        const { total } = run(steps)
        const forwardMs = steps.reduce((sum, step) => sum + Math.max(0, step), 0)
        expect(total).toBeGreaterThanOrEqual(0)
        expect(total).toBeLessThanOrEqual(Math.floor(forwardMs / 1000))
        if (total > 0 && steps.some((step) => step < 0)) seen.backwardAccrued += 1
      }),
      { seed, examples, numRuns: RANDOM_RUNS + examples.length },
    )
    expect(seen.backwardAccrued, `backwardAccrued seed=${seed}`).toBeGreaterThanOrEqual(1)
  })
})
