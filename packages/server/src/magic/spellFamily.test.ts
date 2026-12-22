import { describe, it, expect } from 'vitest'
import { SPELL_NO, ospellOf } from 'shared'
import { SUPPORT_SPELLS } from './supportSpells.js'
import { DEBUFF_CAST_RULES } from './debuffSpells.js'
import { BUFF_CAST_RULES } from './buffSpells.js'
import { spellFamilyOf } from './spellFamily.js'

/**
 * 주문 계열 조회 테스트 — 시전 게이트 ⑥과 같은 표(공격 → 지원 → 디버프 → 버프)에서 계열과 표 행을 찾는다.
 */
describe('spellFamilyOf', () => {
  it('공격 주문은 offensive와 ospell 행을 돌려준다', () => {
    const family = spellFamilyOf(SPELL_NO.SHURTS)
    expect(family).toEqual({ kind: 'offensive', row: ospellOf(SPELL_NO.SHURTS) })
  })

  it('지원 주문은 support와 지원 주문 표 행을 돌려준다', () => {
    const family = spellFamilyOf(SPELL_NO.SVIGOR)
    expect(family).toEqual({ kind: 'support', row: SUPPORT_SPELLS.get(SPELL_NO.SVIGOR) })
  })

  it('디버프 주문은 debuff와 디버프 시전 규칙 행을 돌려준다', () => {
    const family = spellFamilyOf(SPELL_NO.SBLIND)
    expect(family).toEqual({ kind: 'debuff', row: DEBUFF_CAST_RULES.get(SPELL_NO.SBLIND) })
  })

  it('버프 주문은 buff와 버프 시전 규칙 행을 돌려준다', () => {
    const family = spellFamilyOf(SPELL_NO.SBLESS)
    expect(family).toEqual({ kind: 'buff', row: BUFF_CAST_RULES.get(SPELL_NO.SBLESS) })
  })

  it('네 표 어디에도 없는 주문은 undefined다', () => {
    expect(spellFamilyOf(SPELL_NO.STELEP)).toBeUndefined()
  })

  it('범위 밖 주문번호(-1·56)는 undefined다', () => {
    expect(spellFamilyOf(-1)).toBeUndefined()
    expect(spellFamilyOf(56)).toBeUndefined()
  })

  it('주문 0~55 가운데 49종이 네 계열 중 하나로 분류된다', () => {
    const classified = Array.from({ length: 56 }, (_, n) => spellFamilyOf(n)).filter(
      (f) => f !== undefined,
    )
    expect(classified).toHaveLength(49)
  })
})
