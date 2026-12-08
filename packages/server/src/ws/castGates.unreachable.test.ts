import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, spellByNo } from 'shared'
import { makeCaster, makeRoom } from '../magic/offensiveSpell.testutil.js'
import { checkCastGates } from './castGates.js'

/**
 * ⑧ 방어선 — `evaluateGate`가 'class' 실패를 돌려주면 통과로 흘리지 않고 throw한다.
 * checkCastGates는 requiredClasses를 넘기지 않으므로 실제 경로로는 도달할 수 없어, 이 파일에서만
 * 게이트 모듈을 대체한다(다른 테스트 파일에 mock이 새지 않도록 분리).
 */
vi.mock('../magic/gate.js', () => ({
  evaluateGate: () => ({ passed: false, failure: 'class' }),
}))

describe('checkCastGates — ⑧ 도달 불가 class 실패', () => {
  it("evaluateGate가 'class'를 돌려주면 throw한다", () => {
    const name = spellByNo(SPELL_NO.SHURTS)?.koreanName ?? ''
    expect(() =>
      checkCastGates({
        flags: '',
        spellQuery: name,
        room: makeRoom(),
        now: 100,
        nextCastAt: 0,
        caster: makeCaster(),
      }),
    ).toThrow()
  })
})
