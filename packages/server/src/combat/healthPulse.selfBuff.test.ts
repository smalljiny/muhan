import { describe, it, expect } from 'vitest'
import type { Character } from 'shared'
import { RPHARM } from '../world/roomFlags.js'
import { NOW, ctxOf, fixedRng, makeChar, roomWith } from './dotFixtures.testutil.js'
import { resolveHealthPulse } from './healthPulse.js'

/**
 * resolveHealthPulse — 해로운 방(분기 C)의 다음 주기 `5 - 3*bonus[piety]`가 유효 신앙심
 * (`effectiveStatsAt`)을 읽는다(class-self-buff-skills §3.4 now 행). 신원법 활성이면 신앙심 +5.
 * 활성 기술이 없을 때의 값은 `healthPulse.test.ts`가 그대로 고정한다.
 */

/** 기준 픽스처의 piety 14(bonus 1) → 신원법 활성 19(bonus 2). */
function harmInterval(over: Partial<Character> = {}): number {
  return resolveHealthPulse(makeChar(over), roomWith(RPHARM), ctxOf(fixedRng(3))).intervalSec
}

describe('resolveHealthPulse — 유효 신앙심(신원법)', () => {
  it('활성 기술이 없으면 base 신앙심 14(bonus 1)라 주기 2초다', () => {
    expect(harmInterval()).toBe(2)
  })

  // 음수 주기는 원본과 같다 — interval은 부호 있는 long(mstruct.h:54)이고 클램프 없이
  // `t > ltime + interval`(mtype.h LT)로 비교해 다음 틱에 바로 다시 돈다.
  it('신원법 활성이면 유효 신앙심 19(bonus 2)라 주기 -1초다', () => {
    expect(harmInterval({ selfBuffs: { pray: { until: NOW + 60, readyAt: NOW + 600 } } })).toBe(-1)
  })

  it('정리 전 만료값(until < now)이면 base 결과와 같다', () => {
    expect(harmInterval({ selfBuffs: { pray: { until: NOW - 1, readyAt: NOW + 600 } } })).toBe(2)
  })
})
