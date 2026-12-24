import { describe, it, expect } from 'vitest'
import { SPELL_NO } from 'shared'
import { CARETAKER, CLERIC, FIGHTER, INVINCIBLE, MAGE, SUB_DM } from '../combat/constants.js'
import { RSUVIV } from '../world/moveGates.js'
import { BUFF_CAST_RULES, type BuffCastRule } from './buffSpells.js'
import { passesBuffStep, passesDebuffStep, passesSupportStep } from './castSteps.js'
import { DEBUFF_CAST_RULES, type DebuffCastRule } from './debuffSpells.js'
import { makeCaster, makeRoom, roomWith } from './offensiveSpell.testutil.js'
import { SUPPORT_SPELLS, type SupportSpell } from './supportSpells.js'

/** 단계 판정의 통과·거부 경계. 표 값에 기대지 않도록 실행 행의 필요한 필드만 덮어쓴다. */

function supportRule(over: Partial<SupportSpell> = {}): SupportSpell {
  const row = SUPPORT_SPELLS.get(SPELL_NO.SVIGOR)
  if (row === undefined) throw new Error('지원 표에 회복이 없다')
  return { ...row, manaCost: 10, ...over }
}

function debuffRule(over: Partial<DebuffCastRule> = {}): DebuffCastRule {
  const row = DEBUFF_CAST_RULES.get(SPELL_NO.SBLIND)
  if (row === undefined) throw new Error('디버프 표에 실명이 없다')
  return { ...row, manaCost: 10, minClass: SUB_DM, ...over }
}

function buffRule(): BuffCastRule {
  const row = BUFF_CAST_RULES.get(SPELL_NO.SBLESS)
  if (row === undefined) throw new Error('버프 표에 성현진이 없다')
  return { ...row, manaCost: 10 }
}

describe('passesSupportStep', () => {
  it.each([
    [10, true],
    [9, false],
  ])('마나 %i / 비용 10 → %s', (mpCurrent, expected) => {
    const caster = makeCaster({ mpCurrent })
    expect(passesSupportStep(caster, supportRule(), 'mana')).toBe(expected)
  })

  it.each([
    ['목록 안', [CLERIC], CLERIC, true],
    ['목록 밖', [CLERIC], MAGE, false],
    ['무적 우회', [CLERIC], INVINCIBLE, true],
    ['무적 바로 아래', [CLERIC], INVINCIBLE - 1, false],
    ['목록 없음', undefined, FIGHTER, true],
    ['빈 목록 + 무적', [], INVINCIBLE, true],
    ['빈 목록 + 무적 아래', [], INVINCIBLE - 1, false],
  ])('클래스: %s', (_name, allowedClasses, cls, expected) => {
    const spell = supportRule({ allowedClasses })
    expect(passesSupportStep(makeCaster({ class: cls }), spell, 'class')).toBe(expected)
  })

  it.each([true, false])('습득 %s', (known) => {
    const spell = supportRule()
    const caster = makeCaster({ knows: (no) => known && no === spell.spellNo })
    expect(passesSupportStep(caster, spell, 'knowledge')).toBe(known)
  })
})

describe('passesDebuffStep', () => {
  it.each([
    [10, true],
    [9, false],
  ])('마나 %i / 비용 10 → %s', (mpCurrent, expected) => {
    const caster = makeCaster({ mpCurrent })
    expect(passesDebuffStep(caster, debuffRule(), makeRoom(), 'mana')).toBe(expected)
  })

  it.each([
    [SUB_DM + 1, true],
    [SUB_DM, true],
    [SUB_DM - 1, false],
    [CARETAKER - 1, false],
  ])('클래스 %i / 하한 SUB_DM → %s', (cls, expected) => {
    const caster = makeCaster({ class: cls })
    expect(passesDebuffStep(caster, debuffRule(), makeRoom(), 'class')).toBe(expected)
  })

  it('class 단계에 minClass가 없으면 던진다', () => {
    const rule = debuffRule({ minClass: undefined })
    expect(() => passesDebuffStep(makeCaster(), rule, makeRoom(), 'class')).toThrow(
      `DEBUFF_CAST_RULES ${rule.spellNo}: class 단계에 minClass가 없다`,
    )
  })

  it('대련장 단계는 일반 방을 통과시키고 대련장을 거부한다', () => {
    const rule = debuffRule()
    expect(passesDebuffStep(makeCaster(), rule, makeRoom(), 'arena')).toBe(true)
    expect(passesDebuffStep(makeCaster(), rule, roomWith(RSUVIV), 'arena')).toBe(false)
  })

  it.each([true, false])('습득 %s', (known) => {
    const rule = debuffRule()
    const caster = makeCaster({ knows: (no) => known && no === rule.spellNo })
    expect(passesDebuffStep(caster, rule, makeRoom(), 'knowledge')).toBe(known)
  })
})

describe('passesBuffStep', () => {
  it.each([
    [10, true],
    [9, false],
  ])('마나 %i / 비용 10 → %s', (mpCurrent, expected) => {
    expect(passesBuffStep(makeCaster({ mpCurrent }), buffRule(), 'mana')).toBe(expected)
  })

  it.each([true, false])('습득 %s', (known) => {
    const rule = buffRule()
    const caster = makeCaster({ knows: (no) => known && no === rule.spellNo })
    expect(passesBuffStep(caster, rule, 'knowledge')).toBe(known)
  })
})
