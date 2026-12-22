import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  resolveHpMax,
  resolveMpMax,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
} from './maxResolvers.js'
import { computeHpMax, computeMpMax } from '../stats/derived.js'
import type { EffectiveStatContext } from '../stats/context.js'

/**
 * 향상 가산분(stat-upgrade-purchase 스펙 §3.2·D3) — 초인(class 10) 갈래만 800/600에
 * `hpMaxBonus`/`mpMaxBonus`를 더한다. 다른 직업은 키가 있어도 닫힌 식 그대로다.
 */
const CARETAKER = 10
const ACTIVE_UP_DMG = { until: 1120, readyAt: 2200 }

/** 닫힌 식 입력 조립(읽지 않는 6필드는 더미). */
function closedFormContext(characterClass: number, level: number): EffectiveStatContext {
  return {
    effectiveDexterity: 0,
    effectiveStrength: 0,
    equipArmor: 0,
    protection: false,
    characterClass,
    level,
    weaponAdjustment: 0,
    weaponProficiency: 0,
  }
}

const classArb = fc.integer({ min: 1, max: 11 })
const levelArb = fc.integer({ min: 1, max: 127 })
const bonusArb = fc.integer({ min: 0, max: 1_000_000 })

describe('초인 최대치 가산분', () => {
  const char = { class: CARETAKER, level: 50, hpMaxBonus: 1200, mpMaxBonus: 1100 }

  it('기본 최대치 800/600에 가산분을 더한다', () => {
    expect(resolveHpMax(char)).toBe(2000)
    expect(resolveMpMax(char)).toBe(1700)
  })

  it('체력과 도력 가산분은 서로 섞이지 않는다', () => {
    const hpOnly = { class: CARETAKER, level: 50, hpMaxBonus: 1200 }
    const mpOnly = { class: CARETAKER, level: 50, mpMaxBonus: 1100 }
    expect(resolveMpMax(hpOnly)).toBe(600)
    expect(resolveHpMax(mpOnly)).toBe(800)
  })

  it('유효 최대치는 가산분 위에 잠력격발 +100을 활성일 때만 더한다', () => {
    const boosted = { ...char, upDmg: ACTIVE_UP_DMG }
    expect(resolveEffectiveHpMax(boosted, 1120)).toBe(2100)
    expect(resolveEffectiveMpMax(boosted, 1120)).toBe(1800)
    expect(resolveEffectiveHpMax(boosted, 1121)).toBe(2000)
    expect(resolveEffectiveMpMax(boosted, 1121)).toBe(1700)
  })

  it('키 부재와 0은 같은 최대치다', () => {
    const absent = { class: CARETAKER, level: 50 }
    const zero = { ...absent, hpMaxBonus: 0, mpMaxBonus: 0 }
    expect(resolveHpMax(zero)).toBe(resolveHpMax(absent))
    expect(resolveMpMax(zero)).toBe(resolveMpMax(absent))
    expect(resolveHpMax(absent)).toBe(800)
    expect(resolveMpMax(absent)).toBe(600)
  })
})

describe('초인이 아닌 직업', () => {
  it.each([1, 9, 11])('class %d은 가산분 키가 있어도 최대치가 바뀌지 않는다', (characterClass) => {
    const base = { class: characterClass, level: 50 }
    const withBonus = { ...base, hpMaxBonus: 1200, mpMaxBonus: 1200 }
    const context = closedFormContext(characterClass, 50)
    expect(resolveHpMax(withBonus)).toBe(computeHpMax(context))
    expect(resolveMpMax(withBonus)).toBe(computeMpMax(context))
  })
})

describe('최대치 property', () => {
  it('가산분이 없으면 닫힌 식(초인은 800/600)과 같다', () => {
    fc.assert(
      fc.property(classArb, levelArb, (characterClass, level) => {
        const char = { class: characterClass, level }
        const context = closedFormContext(characterClass, level)
        const isCaretaker = characterClass === CARETAKER
        expect(resolveHpMax(char)).toBe(isCaretaker ? 800 : computeHpMax(context))
        expect(resolveMpMax(char)).toBe(isCaretaker ? 600 : computeMpMax(context))
      }),
    )
  })

  it('초인이면 레벨과 무관하게 800/600 + 가산분이다', () => {
    fc.assert(
      fc.property(levelArb, bonusArb, bonusArb, (level, hpMaxBonus, mpMaxBonus) => {
        const char = { class: CARETAKER, level, hpMaxBonus, mpMaxBonus }
        expect(resolveHpMax(char)).toBe(800 + hpMaxBonus)
        expect(resolveMpMax(char)).toBe(600 + mpMaxBonus)
      }),
    )
  })
})
