import { describe, it, expect } from 'vitest'
import type { Character } from 'shared'
import { makeChar } from '../combat/dotFixtures.testutil.js'
import { regenVitals } from './regen.js'

/**
 * regenVitals — 도력 재생의 `int > 17` 가산이 유효 지식(`effectiveStatsAt`)을 읽는다
 * (class-self-buff-skills §3.4 now 행). 참선 활성이면 지식 +3. 활성 기술이 없을 때의 값은
 * `regen.test.ts`가 그대로 고정한다.
 */

const NOW = 1000
/** base 지식 15 — 참선 활성이면 18이 돼 `int > 17`을 넘는다. */
const BASE_STATS: Character['stats'] = [16, 18, 16, 15, 14]
/** 비-harm·비-RHEALR 방. */
const PLAIN_ROOM = { flags: [0, 0] }

function regenMp(over: Partial<Character> = {}): number {
  const char = makeChar({ stats: BASE_STATS, mpCurrent: 10, ...over })
  return regenVitals(char, PLAIN_ROOM, NOW).mpCurrent
}

describe('regenVitals — 유효 지식(참선)', () => {
  it('활성 기술이 없으면 base 지식 15라 도력 +5만 오른다', () => {
    expect(regenMp()).toBe(15)
  })

  it('참선 활성이면 유효 지식 18의 +1이 붙어 도력 +6이 오른다', () => {
    expect(regenMp({ selfBuffs: { meditate: { until: NOW + 60, readyAt: NOW + 700 } } })).toBe(16)
  })

  it('정리 전 만료값(until < now)이면 base 결과와 같다', () => {
    expect(regenMp({ selfBuffs: { meditate: { until: NOW - 1, readyAt: NOW + 700 } } })).toBe(15)
  })
})
