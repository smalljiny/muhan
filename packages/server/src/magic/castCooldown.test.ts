import { describe, it, expect } from 'vitest'
import {
  ASSASSIN,
  BARBARIAN,
  CARETAKER,
  CLERIC,
  DM,
  FIGHTER,
  INVINCIBLE,
  MAGE,
  PALADIN,
  RANGER,
  SUB_DM,
  THIEF,
} from '../combat/constants.js'
import { spellCooldownSeconds } from './castCooldown.js'

/**
 * spellCooldownSeconds 단위 테스트 — 시전 성공 직후 LT_SPELL interval(magic1.c:103-112).
 *   CLERIC·MAGE·CARETAKER → 3, DM·SUB_DM → 0, 그 외 → 5
 */
describe('spellCooldownSeconds — 클래스별 재시전 대기시간(초)', () => {
  it.each([
    ['CLERIC', CLERIC],
    ['MAGE', MAGE],
    ['CARETAKER', CARETAKER],
  ])('%s는 3초다', (_name, cls) => {
    expect(spellCooldownSeconds(cls)).toBe(3)
  })

  it.each([
    ['DM', DM],
    ['SUB_DM', SUB_DM],
  ])('%s는 0초다', (_name, cls) => {
    expect(spellCooldownSeconds(cls)).toBe(0)
  })

  it.each([
    ['class 0(미지정)', 0],
    ['ASSASSIN', ASSASSIN],
    ['BARBARIAN', BARBARIAN],
    ['FIGHTER', FIGHTER],
    ['PALADIN', PALADIN],
    ['RANGER', RANGER],
    ['THIEF', THIEF],
    ['INVINCIBLE', INVINCIBLE],
  ])('그 외 클래스 %s는 5초다', (_name, cls) => {
    expect(spellCooldownSeconds(cls)).toBe(5)
  })
})
