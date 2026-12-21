import { describe, it, expect } from 'vitest'
import {
  TURN_COOLDOWN_SKILLS,
  TURN_COOLDOWN_SKILL_RULES,
  canUseTurnCooldownSkill,
  capTurnCooldownChance,
  turnCooldownChance,
  type TurnCooldownAttacker,
  type TurnCooldownSkill,
} from './turnCooldownSkill.js'

/**
 * 대기 공유 기술 규칙표·성공률 — 원본 대조 표(스펙 §1.1.1, D3·D4).
 *
 * 기대값은 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/{command7,magic3}.c` 출력에서 손으로 계산한
 * 리터럴이다. 구현 상수로 기대값을 만들지 않는다. `bonus[]`는 10-13 → 0, 14-16 → 1, 17-19 → 2,
 * 20-23 → 3, 24-28 → 4, 29-34 → 5, 44+ → 7. `c(level) = trunc((level+3)/4)`.
 */

/** 클래스 번호(mtype.h:94-105) — 기대값 리터럴용. */
const ASSASSIN = 1
const CLERIC = 3
const MAGE = 5
const PALADIN = 6
const RANGER = 7
const INVINCIBLE = 9

function attacker(overrides: Partial<TurnCooldownAttacker> = {}): TurnCooldownAttacker {
  return {
    level: 5,
    class: INVINCIBLE,
    dexterity: 10,
    piety: 10,
    effectiveIntelligence: 10,
    ...overrides,
  }
}

describe('TURN_COOLDOWN_SKILLS — 규칙표', () => {
  it('기술 키는 원본 함수 이름 네 개다', () => {
    expect(TURN_COOLDOWN_SKILLS).toEqual(['magic_stop', 'poison_mon', 'turn', 'absorb'])
  })

  const intervalRows: readonly {
    skill: TurnCooldownSkill
    interval: number
    requiresUndead: boolean
  }[] = [
    // command7.c:1253
    { skill: 'magic_stop', interval: 20, requiresUndead: false },
    // command7.c:1360
    { skill: 'poison_mon', interval: 15, requiresUndead: false },
    // magic3.c:223 · magic3.c:189
    { skill: 'turn', interval: 30, requiresUndead: true },
    // magic3.c:344
    { skill: 'absorb', interval: 30, requiresUndead: false },
  ]

  it.each(intervalRows)(
    '$skill 간격 $interval·언데드 필요 $requiresUndead',
    ({ skill, interval, requiresUndead }) => {
      expect(TURN_COOLDOWN_SKILL_RULES[skill].interval).toBe(interval)
      expect(TURN_COOLDOWN_SKILL_RULES[skill].requiresUndead).toBe(requiresUndead)
    },
  )
})

describe('canUseTurnCooldownSkill — 허용 클래스와 class >= INVINCIBLE', () => {
  const rows: readonly { skill: TurnCooldownSkill; allowed: readonly number[] }[] = [
    // command7.c:1218 — 포졸(7)·≥무적
    { skill: 'magic_stop', allowed: [7, 9, 10, 11, 12] },
    // command7.c:1323 — 자객(1)·≥무적
    { skill: 'poison_mon', allowed: [1, 9, 10, 11, 12] },
    // magic3.c:173 — 불제자(3)·무사(6)·≥무적
    { skill: 'turn', allowed: [3, 6, 9, 10, 11, 12] },
    // magic3.c:301 — 도술사(5)·≥무적
    { skill: 'absorb', allowed: [5, 9, 10, 11, 12] },
  ]

  it.each(rows)('$skill 허용 $allowed', ({ skill, allowed }) => {
    for (let cls = 0; cls <= 12; cls += 1) {
      expect(canUseTurnCooldownSkill(skill, cls), `class ${cls}`).toBe(allowed.includes(cls))
    }
  })
})

describe('capTurnCooldownChance — MIN(chance, 80), 하한 없음', () => {
  const rows: readonly { raw: number; capped: number }[] = [
    // command7.c:1256
    { raw: 79, capped: 79 },
    // command7.c:1256
    { raw: 80, capped: 80 },
    // command7.c:1363
    { raw: 81, capped: 80 },
    // magic3.c:227
    { raw: 200, capped: 80 },
    // magic3.c:348 — 하한 없음
    { raw: -5, capped: -5 },
  ]

  it.each(rows)('계산값 $raw → $capped', ({ raw, capped }) => {
    expect(capTurnCooldownChance(raw)).toBe(capped)
  })
})

describe('turnCooldownChance — 기술별 식', () => {
  const rows: readonly {
    name: string
    skill: TurnCooldownSkill
    a: Partial<TurnCooldownAttacker>
    targetLevel: number
    chance: number
  }[] = [
    // command7.c:1254 — Δc 2*20 + bonus[17]=2 *6 = 52
    {
      name: '혈도봉쇄 무적',
      skill: 'magic_stop',
      a: { level: 9, dexterity: 17 },
      targetLevel: 1,
      chance: 52,
    },
    // command7.c:1257 — 포졸은 상한 뒤 +10
    {
      name: '혈도봉쇄 포졸 +10',
      skill: 'magic_stop',
      a: { level: 9, dexterity: 17, class: RANGER },
      targetLevel: 1,
      chance: 62,
    },
    // command7.c:1361
    {
      name: '독살포 자객',
      skill: 'poison_mon',
      a: { level: 9, dexterity: 17, class: ASSASSIN },
      targetLevel: 1,
      chance: 52,
    },
    // command7.c:1363 — 독살포에는 포졸 +10 줄이 없다
    {
      name: '독살포 포졸 가산 없음',
      skill: 'poison_mon',
      a: { level: 9, dexterity: 17, class: RANGER },
      targetLevel: 1,
      chance: 52,
    },
    // magic3.c:226 — 40 + bonus[14]=1 *5 + 25
    {
      name: '방혼술 불제자 25',
      skill: 'turn',
      a: { level: 9, piety: 14, class: CLERIC },
      targetLevel: 1,
      chance: 70,
    },
    // magic3.c:226 — 무사는 15
    {
      name: '방혼술 무사 15',
      skill: 'turn',
      a: { level: 9, piety: 14, class: PALADIN },
      targetLevel: 1,
      chance: 60,
    },
    // magic3.c:226 — class >= INVINCIBLE은 PALADIN이 아니므로 25
    {
      name: '방혼술 무적 25',
      skill: 'turn',
      a: { level: 9, piety: 14, class: INVINCIBLE },
      targetLevel: 1,
      chance: 70,
    },
    // magic3.c:347 — 40 + bonus[24]=4 *5
    {
      name: '흡성대법 도술사',
      skill: 'absorb',
      a: { level: 9, effectiveIntelligence: 24, class: MAGE },
      targetLevel: 1,
      chance: 60,
    },
    // command7.c:1256 — 60 + 18 = 78
    {
      name: '혈도봉쇄 상한 이웃 78',
      skill: 'magic_stop',
      a: { level: 13, dexterity: 20 },
      targetLevel: 1,
      chance: 78,
    },
    // command7.c:1256 — 80
    {
      name: '혈도봉쇄 상한 80',
      skill: 'magic_stop',
      a: { level: 17, dexterity: 10 },
      targetLevel: 1,
      chance: 80,
    },
    // command7.c:1256 — 40 + 42 = 82 → 80
    {
      name: '혈도봉쇄 상한 82 → 80',
      skill: 'magic_stop',
      a: { level: 9, dexterity: 44 },
      targetLevel: 1,
      chance: 80,
    },
    // command7.c:1257 — 82 → 80 → 포졸 90
    {
      name: '혈도봉쇄 포졸 상한 90',
      skill: 'magic_stop',
      a: { level: 9, dexterity: 44, class: RANGER },
      targetLevel: 1,
      chance: 90,
    },
    // command7.c:1363 — 독살포 82 → 80
    {
      name: '독살포 상한 82 → 80',
      skill: 'poison_mon',
      a: { level: 9, dexterity: 44, class: ASSASSIN },
      targetLevel: 1,
      chance: 80,
    },
    // magic3.c:227 — 40 + 10 + 25 = 75
    {
      name: '방혼술 상한 이웃 75',
      skill: 'turn',
      a: { level: 9, piety: 17, class: CLERIC },
      targetLevel: 1,
      chance: 75,
    },
    // magic3.c:227 — 40 + 15 + 25 = 80
    {
      name: '방혼술 상한 80',
      skill: 'turn',
      a: { level: 9, piety: 20, class: CLERIC },
      targetLevel: 1,
      chance: 80,
    },
    // magic3.c:227 — 40 + 20 + 25 = 85 → 80
    {
      name: '방혼술 상한 85 → 80',
      skill: 'turn',
      a: { level: 9, piety: 24, class: CLERIC },
      targetLevel: 1,
      chance: 80,
    },
    // magic3.c:348 — 60 + 15 = 75
    {
      name: '흡성대법 상한 이웃 75',
      skill: 'absorb',
      a: { level: 13, effectiveIntelligence: 20, class: MAGE },
      targetLevel: 1,
      chance: 75,
    },
    // magic3.c:348 — 60 + 20 = 80
    {
      name: '흡성대법 상한 80',
      skill: 'absorb',
      a: { level: 13, effectiveIntelligence: 24, class: MAGE },
      targetLevel: 1,
      chance: 80,
    },
    // magic3.c:348 — 60 + 25 = 85 → 80
    {
      name: '흡성대법 상한 85 → 80',
      skill: 'absorb',
      a: { level: 13, effectiveIntelligence: 29, class: MAGE },
      targetLevel: 1,
      chance: 80,
    },
    // command7.c:1256 — 하한 없음: Δc -5 → -100
    {
      name: '혈도봉쇄 음수 그대로',
      skill: 'magic_stop',
      a: { level: 1 },
      targetLevel: 21,
      chance: -100,
    },
    // command7.c:1257 — 음수에도 포졸 +10
    {
      name: '혈도봉쇄 포졸 음수 +10',
      skill: 'magic_stop',
      a: { level: 1, class: RANGER },
      targetLevel: 21,
      chance: -90,
    },
    // command7.c:1363
    {
      name: '독살포 음수 그대로',
      skill: 'poison_mon',
      a: { level: 1, class: ASSASSIN },
      targetLevel: 21,
      chance: -100,
    },
    // magic3.c:227 — -100 + 25
    {
      name: '방혼술 음수 그대로',
      skill: 'turn',
      a: { level: 1, class: CLERIC },
      targetLevel: 21,
      chance: -75,
    },
    // magic3.c:348
    {
      name: '흡성대법 음수 그대로',
      skill: 'absorb',
      a: { level: 1, class: MAGE },
      targetLevel: 21,
      chance: -100,
    },
  ]

  it.each(rows)('$name → $chance', ({ skill, a, targetLevel, chance }) => {
    expect(turnCooldownChance(skill, attacker(a), targetLevel)).toBe(chance)
  })
})

describe('turnCooldownChance — 유효 능력치(D4)', () => {
  // command7.c:1255 — 민첩은 전투상태 dexterity(활보법 가산 반영)
  it('혈도봉쇄·독살포는 dexterity를 쓴다', () => {
    const base = attacker({ dexterity: 10 })
    const buffed = attacker({ dexterity: 17 })
    expect(turnCooldownChance('magic_stop', base, 5)).toBe(0)
    expect(turnCooldownChance('magic_stop', buffed, 5)).toBe(12)
    expect(turnCooldownChance('poison_mon', base, 5)).toBe(0)
    expect(turnCooldownChance('poison_mon', buffed, 5)).toBe(12)
  })

  // magic3.c:226 — 신앙심은 전투상태 piety(신원법 가산 반영)
  it('방혼술은 piety를 쓴다', () => {
    expect(turnCooldownChance('turn', attacker({ piety: 10 }), 5)).toBe(25)
    expect(turnCooldownChance('turn', attacker({ piety: 17 }), 5)).toBe(35)
  })

  // magic3.c:347 — 지식은 전투상태 effectiveIntelligence(참선 가산 반영)
  it('흡성대법은 effectiveIntelligence를 쓴다', () => {
    expect(turnCooldownChance('absorb', attacker({ effectiveIntelligence: 10 }), 5)).toBe(0)
    expect(turnCooldownChance('absorb', attacker({ effectiveIntelligence: 17 }), 5)).toBe(10)
  })

  // magic3.c:347 — 다른 능력치 가산은 흡성대법 성공률에 영향이 없다
  it('흡성대법은 dexterity·piety 가산을 무시한다', () => {
    expect(turnCooldownChance('absorb', attacker({ dexterity: 44, piety: 44 }), 5)).toBe(0)
  })
})
