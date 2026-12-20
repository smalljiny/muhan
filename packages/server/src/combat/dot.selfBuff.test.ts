import { describe, it, expect } from 'vitest'
import type { Character } from 'shared'
import { RPHARM } from '../world/roomFlags.js'
import { resolvePlayerDot } from './dot.js'
import { NOW, ctxOf, fixedRng, makeChar, roomWith } from './dotFixtures.testutil.js'

/**
 * resolvePlayerDot — 분기 C 말단 도력 재생의 `int > 17` 가산이 유효 지식(`effectiveStatsAt`)을
 * 읽는다(class-self-buff-skills §3.4 now 행). 참선 활성이면 지식 +3. 활성 기술이 없을 때의 값은
 * `dot.test.ts`가 그대로 고정한다.
 */

/** base 지식 15 — 참선 활성이면 18. 나머지는 기준 픽스처와 같다. */
const BASE_STATS: Character['stats'] = [16, 18, 16, 15, 14]

/** 순수 RPHARM 방(질병·독 없음, 무저항 아님)에서 한 번 계산한 도력. */
function harmMp(over: Partial<Character> = {}): number {
  const char = makeChar({ stats: BASE_STATS, ...over })
  return resolvePlayerDot(char, roomWith(RPHARM), ctxOf(fixedRng(3))).character.mpCurrent
}

describe('resolvePlayerDot — 유효 지식(참선)', () => {
  it('활성 기술이 없으면 base 지식 15라 도력 +2만 오른다', () => {
    expect(harmMp()).toBe(22)
  })

  it('참선 활성이면 유효 지식 18의 +1이 붙어 도력 +3이 오른다', () => {
    expect(harmMp({ selfBuffs: { meditate: { until: NOW + 60, readyAt: NOW + 700 } } })).toBe(23)
  })

  it('정리 전 만료값(until < now)이면 base 결과와 같다', () => {
    expect(harmMp({ selfBuffs: { meditate: { until: NOW - 1, readyAt: NOW + 700 } } })).toBe(22)
  })
})
