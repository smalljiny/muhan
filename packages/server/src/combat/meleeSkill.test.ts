import { describe, it, expect } from 'vitest'
import {
  MELEE_SKILLS,
  MELEE_SKILL_SLOT,
  canUseMeleeSkill,
  circleLevel,
  circleChance,
  bashChance,
  kickChance,
  skillHitThreshold,
  rollSkillHit,
  rollSkillChance,
  type MeleeSkill,
  type SkillAttacker,
  type SkillTarget,
} from './meleeSkill.js'
import { seqRng, spyRng } from './dice.testutil.js'
import { flagsWith } from './combatTick.testutil.js'

/**
 * 직업 전투 기술 순수 규칙의 자격·성공률·명중 — 원본 command7.c:342-522(기습)·command8.c:340-477(교란)·
 * 487-703(맹공)·1157-1336(차기) 대조. 기대값은 원문에서 손으로 계산한 리터럴이다(구현 상수 import 금지).
 * 클래스 번호: 1 자객 · 2 권법가(BARBARIAN) · 3 성직자 · 4 검사(FIGHTER) · 5 마법사 · 6 성기사 ·
 * 7 레인저 · 8 도둑 · 9 무적 · 10 운영진 · 11 부운영자 · 12 운영자.
 * bonus[]: 3 → −3, 10 → 0, 17 → 2, 24 → 4.
 */

const bit = (n: number): string => flagsWith(n)

function attacker(over: Partial<SkillAttacker> = {}): SkillAttacker {
  return { level: 5, dexterity: 17, effectiveStrength: 17, class: 4, blind: false, ...over }
}
function target(over: Partial<SkillTarget> = {}): SkillTarget {
  return { kind: 'monster', level: 1, dexterity: 10, ...over }
}

describe('클래스 자격과 대기 슬롯', () => {
  const rows: { line: string; skill: MeleeSkill; allowed: number[] }[] = [
    { line: 'command7.c:352', skill: 'backstab', allowed: [1, 8, 9, 10, 11, 12] },
    { line: 'command8.c:361', skill: 'circle', allowed: [2, 4, 9, 10, 11, 12] },
    { line: 'command8.c:508', skill: 'bash', allowed: [2, 4, 9, 10, 11, 12] },
    { line: 'command8.c:1174', skill: 'kick', allowed: [2, 9, 10, 11, 12] },
  ]
  it.each(rows)('$line $skill 허용 클래스는 $allowed', ({ skill, allowed }) => {
    const actual = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((c) =>
      canUseMeleeSkill(skill, c),
    )
    expect(actual).toEqual(allowed)
  })

  it('네 기술 키와 슬롯 — 차기만 LT_KICK', () => {
    expect([...MELEE_SKILLS]).toEqual(['backstab', 'circle', 'bash', 'kick'])
    expect(MELEE_SKILL_SLOT).toEqual({
      backstab: 'attack',
      circle: 'attack',
      bash: 'attack',
      kick: 'kick',
    })
  })
})

describe('circleLevel = trunc((level + 3)/4)', () => {
  it.each([
    [0, 0],
    [1, 1],
    [4, 1],
    [5, 2],
    [40, 10],
  ])('level %i → %i', (level, expected) => {
    expect(circleLevel(level)).toBe(expected)
  })
})

describe('교란 성공률 (command8.c:430-436)', () => {
  const rows: {
    line: string
    a: Partial<SkillAttacker>
    t: Partial<SkillTarget>
    expected: number
  }[] = [
    { line: 'command8.c:430', a: {}, t: {}, expected: 64 },
    {
      line: 'command8.c:430',
      a: { level: 1, dexterity: 3 },
      t: { level: 40, dexterity: 24 },
      expected: -54,
    },
    {
      line: 'command8.c:433',
      a: { level: 9, dexterity: 10 },
      t: { level: 9, flags: bit(14) },
      expected: 39,
    },
    {
      line: 'command8.c:432',
      a: { level: 9, dexterity: 10 },
      t: { kind: 'player', level: 9, flags: bit(14) },
      expected: 50,
    },
    { line: 'command8.c:434', a: { level: 40, dexterity: 24 }, t: {}, expected: 80 },
    { line: 'command8.c:435', a: { level: 40, dexterity: 24 }, t: { flags: bit(44) }, expected: 1 },
    {
      line: 'command8.c:435',
      a: { level: 1, dexterity: 3, blind: true },
      t: { level: 40 },
      expected: 1,
    },
  ]
  it.each(rows)('$line → $expected', ({ a, t, expected }) => {
    expect(circleChance(attacker(a), target(t))).toBe(expected)
  })
})

describe('맹공 성공률 (command8.c:608-614)', () => {
  const rows: {
    line: string
    a: Partial<SkillAttacker>
    t: Partial<SkillTarget>
    expected: number
  }[] = [
    { line: 'command8.c:608', a: {}, t: {}, expected: 70 },
    { line: 'command8.c:611', a: { class: 2 }, t: {}, expected: 75 },
    { line: 'command8.c:611', a: { class: 9 }, t: {}, expected: 70 },
    {
      line: 'command8.c:612',
      a: { level: 40, effectiveStrength: 24, dexterity: 24, class: 2 },
      t: {},
      expected: 85,
    },
    {
      line: 'command8.c:608',
      a: { level: 1, effectiveStrength: 3, dexterity: 3 },
      t: { level: 40, dexterity: 24 },
      expected: -63,
    },
    { line: 'command8.c:614', a: { blind: true }, t: {}, expected: 20 },
  ]
  it.each(rows)('$line → $expected', ({ a, t, expected }) => {
    expect(bashChance(attacker(a), target(t))).toBe(expected)
  })
})

describe('차기 성공률 (command8.c:1273-1280)', () => {
  const rows: { line: string; a: Partial<SkillAttacker>; expected: number }[] = [
    { line: 'command8.c:1276', a: { class: 2 }, expected: 75 },
    { line: 'command8.c:1277', a: { class: 9 }, expected: 70 },
    { line: 'command8.c:1277', a: { class: 10 }, expected: 75 },
    {
      line: 'command8.c:1278',
      a: { level: 40, effectiveStrength: 24, dexterity: 24, class: 2 },
      expected: 85,
    },
    { line: 'command8.c:1280', a: { class: 2, blind: true }, expected: 20 },
  ]
  it.each(rows)('$line → $expected', ({ a, expected }) => {
    expect(kickChance(attacker(a), target())).toBe(expected)
  })
})

describe('명중 임계 skillHitThreshold', () => {
  const rows: {
    line: string
    skill: MeleeSkill
    thaco: number
    armor: number
    hidden: boolean
    expected: number
  }[] = [
    // trunc(−9/8) = −1 (floor면 −2 → 17)
    { line: 'command8.c:628', skill: 'bash', thaco: 15, armor: -9, hidden: false, expected: 16 },
    { line: 'command8.c:1284', skill: 'kick', thaco: 15, armor: 15, hidden: false, expected: 14 },
    { line: 'command8.c:1284', skill: 'kick', thaco: 15, armor: -16, hidden: false, expected: 17 },
    { line: 'command7.c:476', skill: 'backstab', thaco: 15, armor: 15, hidden: true, expected: 16 },
    { line: 'command7.c:476', skill: 'backstab', thaco: 15, armor: -9, hidden: true, expected: 18 },
    {
      line: 'command7.c:478',
      skill: 'backstab',
      thaco: 1,
      armor: 100,
      hidden: false,
      expected: 21,
    },
  ]
  it.each(rows)(
    '$line $skill thaco $thaco armor $armor → $expected',
    ({ skill, thaco, armor, hidden, expected }) => {
      expect(skillHitThreshold({ skill, thaco, armor, hidden })).toBe(expected)
    },
  )
})

describe('1d20 명중 경계 (rollSkillHit)', () => {
  it('command8.c:629 — 굴림 n 명중, n − 1 빗맞음, 범위 (1, 20) 한 번', () => {
    const hit = spyRng([14])
    expect(rollSkillHit(hit.rng, 14)).toBe(true)
    expect(hit.calls).toEqual([[1, 20]])
    const miss = spyRng([13])
    expect(rollSkillHit(miss.rng, 14)).toBe(false)
    expect(miss.calls).toEqual([[1, 20]])
  })

  it('command7.c:478 — 기습 비은신 임계 21은 굴림 20에서도 빗맞음', () => {
    expect(rollSkillHit(seqRng([20]), 21)).toBe(false)
  })
})

describe('1d100 성공률 경계 (rollSkillChance)', () => {
  it('command8.c:616 — 굴림 c 성공, c + 1 실패, 범위 (1, 100) 한 번', () => {
    const ok = spyRng([70])
    expect(rollSkillChance(ok.rng, 70)).toBe(true)
    expect(ok.calls).toEqual([[1, 100]])
    expect(rollSkillChance(seqRng([71]), 70)).toBe(false)
  })

  it('command8.c:447 — 성공률 1이면 굴림 1만 성공', () => {
    expect(rollSkillChance(seqRng([1]), 1)).toBe(true)
    expect(rollSkillChance(seqRng([2]), 1)).toBe(false)
  })

  it('음수 성공률은 어떤 굴림도 실패', () => {
    expect(rollSkillChance(seqRng([1]), -54)).toBe(false)
  })
})
