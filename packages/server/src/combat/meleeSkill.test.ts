import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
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
  backstabDamage,
  bashDamage,
  kickDamage,
  capCaretakerTarget,
  circleDuration,
  bashBefuddleDuration,
  backstabInterval,
  BACKSTAB_MISS_MULTIPLIER,
  CIRCLE_INTERVAL_SUCCESS,
  CIRCLE_INTERVAL_FAIL,
  BASH_INTERVAL,
  KICK_INTERVAL,
  KICK_HIT_INTERVAL,
  type MeleeSkill,
  type SkillAttacker,
  type SkillTarget,
} from './meleeSkill.js'
import type { CombatRng } from './dice.js'
import { seqRng, spyRng } from './dice.testutil.js'
import { ZERO_FLAGS, flagsWith } from './combatTick.testutil.js'
import { F_SET } from '../world/hexFlags.js'

/**
 * 직업 전투 기술 순수 규칙 — 원본 command7.c:342-522(기습)·command8.c:340-477(교란)·487-703(맹공)·
 * 1157-1336(차기) 대조. 기대값은 원문에서 손으로 계산한 리터럴이다(구현 상수 import 금지).
 * 클래스 번호: 1 자객 · 2 권법가(BARBARIAN) · 3 성직자 · 4 검사(FIGHTER) · 5 마법사 · 6 성기사 ·
 * 7 레인저 · 8 도둑 · 9 무적 · 10 운영진 · 11 부운영자 · 12 운영자.
 * bonus[]: 3 → −3, 10 → 0, 17 → 2, 24 → 4.
 */

const ZERO = ZERO_FLAGS
const bit = (n: number): string => flagsWith(n)

function attacker(over: Partial<SkillAttacker> = {}): SkillAttacker {
  return { level: 5, dexterity: 17, effectiveStrength: 17, class: 4, blind: false, ...over }
}
function target(over: Partial<SkillTarget> = {}): SkillTarget {
  return { kind: 'monster', level: 1, dexterity: 10, ...over }
}

/** 원본 범위 안의 값으로 접어 주는 rng — property에서 임의 정수 목록을 굴림으로 쓴다. 반환값을 기록한다. */
function foldRng(seeds: readonly number[]): { rng: CombatRng; returned: number[] } {
  const returned: number[] = []
  let i = 0
  const rng: CombatRng = (min, max) => {
    const seed = seeds[i % seeds.length] ?? 0
    i += 1
    const v = min + (seed % (max - min + 1))
    returned.push(v)
    return v
  }
  return { rng, returned }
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

describe('기습 피해 (command7.c:480-514)', () => {
  const weapon = { ndice: 2, sdice: 6, pdice: 3 }
  const rows: {
    line: string
    cls: number
    rolls: number[]
    expected: number
    calls: [number, number][]
  }[] = [
    {
      line: 'command7.c:486',
      cls: 8,
      rolls: [4, 5, 20],
      expected: 24,
      calls: [
        [1, 6],
        [1, 6],
        [20, 35],
      ],
    },
    {
      line: 'command7.c:486',
      cls: 8,
      rolls: [4, 5, 29],
      expected: 24,
      calls: [
        [1, 6],
        [1, 6],
        [20, 35],
      ],
    },
    {
      line: 'command7.c:486',
      cls: 8,
      rolls: [4, 5, 30],
      expected: 36,
      calls: [
        [1, 6],
        [1, 6],
        [20, 35],
      ],
    },
    {
      line: 'command7.c:486',
      cls: 8,
      rolls: [4, 5, 35],
      expected: 36,
      calls: [
        [1, 6],
        [1, 6],
        [20, 35],
      ],
    },
    {
      line: 'command7.c:488',
      cls: 1,
      rolls: [4, 5],
      expected: 60,
      calls: [
        [1, 6],
        [1, 6],
      ],
    },
    {
      line: 'command7.c:488',
      cls: 9,
      rolls: [4, 5],
      expected: 60,
      calls: [
        [1, 6],
        [1, 6],
      ],
    },
    {
      line: 'command7.c:488',
      cls: 12,
      rolls: [4, 5],
      expected: 60,
      calls: [
        [1, 6],
        [1, 6],
      ],
    },
  ]
  it.each(rows)('$line class $cls rolls $rolls → $expected', ({ cls, rolls, expected, calls }) => {
    const spy = spyRng(rolls)
    expect(backstabDamage(spy.rng, { dice: weapon, attackerClass: cls })).toBe(expected)
    expect(spy.calls).toEqual(calls)
  })

  it('command7.c:480 — 굴림 순서 1d20 → mdice(무기) → mrand(20,35)', () => {
    const spy = spyRng([16, 4, 5, 30])
    expect(rollSkillHit(spy.rng, 16)).toBe(true)
    expect(backstabDamage(spy.rng, { dice: weapon, attackerClass: 8 })).toBe(36)
    expect(spy.calls).toEqual([
      [1, 20],
      [1, 6],
      [1, 6],
      [20, 35],
    ])
  })
})

describe('맹공 피해 (command8.c:616-683)', () => {
  const d6 = { ndice: 1, sdice: 6, pdice: 0 }
  const self = { ndice: 2, sdice: 4, pdice: 0 }
  const rows: {
    line: string
    cls: number
    weapon: typeof d6 | null
    hp: number
    rolls: number[]
    damage: number
    ledger: number
    calls: [number, number][]
  }[] = [
    // 무기 trunc(5*1.5) = 7, 무적은 보정 굴림 없음
    {
      line: 'command8.c:637',
      cls: 9,
      weapon: d6,
      hp: 100,
      rolls: [5],
      damage: 7,
      ledger: 7,
      calls: [[1, 6]],
    },
    // 맨손 mdice(자기)*3 = 7*3
    {
      line: 'command8.c:639',
      cls: 9,
      weapon: null,
      hp: 100,
      rolls: [3, 4],
      damage: 21,
      ledger: 21,
      calls: [
        [1, 4],
        [1, 4],
      ],
    },
    // 권법가 51 → trunc(7*1.5) = 10, 50 → 7
    {
      line: 'command8.c:641',
      cls: 2,
      weapon: d6,
      hp: 100,
      rolls: [5, 51],
      damage: 10,
      ledger: 10,
      calls: [
        [1, 6],
        [1, 100],
      ],
    },
    {
      line: 'command8.c:641',
      cls: 2,
      weapon: d6,
      hp: 100,
      rolls: [5, 50],
      damage: 7,
      ledger: 7,
      calls: [
        [1, 6],
        [1, 100],
      ],
    },
    // 검사 51 → 21, 원장 min(hp, 21) 뒤에 max(trunc(hp/4), n)
    {
      line: 'command8.c:643',
      cls: 4,
      weapon: d6,
      hp: 60,
      rolls: [5, 51],
      damage: 21,
      ledger: 21,
      calls: [
        [1, 6],
        [1, 100],
      ],
    },
    {
      line: 'command8.c:660',
      cls: 4,
      weapon: d6,
      hp: 100,
      rolls: [5, 51],
      damage: 25,
      ledger: 21,
      calls: [
        [1, 6],
        [1, 100],
      ],
    },
    {
      line: 'command8.c:660',
      cls: 4,
      weapon: d6,
      hp: 100,
      rolls: [5, 50],
      damage: 25,
      ledger: 7,
      calls: [
        [1, 6],
        [1, 100],
      ],
    },
    {
      line: 'command8.c:646',
      cls: 4,
      weapon: d6,
      hp: 20,
      rolls: [5, 51],
      damage: 21,
      ledger: 20,
      calls: [
        [1, 6],
        [1, 100],
      ],
    },
    {
      line: 'command8.c:660',
      cls: 4,
      weapon: null,
      hp: 7,
      rolls: [1, 1, 50],
      damage: 6,
      ledger: 6,
      calls: [
        [1, 4],
        [1, 4],
        [1, 100],
      ],
    },
  ]
  it.each(rows)(
    '$line class $cls hp $hp rolls $rolls → $damage / 원장 $ledger',
    ({ cls, weapon, hp, rolls, damage, ledger, calls }) => {
      const spy = spyRng(rolls)
      expect(
        bashDamage(spy.rng, { weapon, selfDice: self, attackerClass: cls, targetHp: hp }),
      ).toEqual({
        damage,
        ledgerAmount: ledger,
      })
      expect(spy.calls).toEqual(calls)
    },
  )

  it('command8.c:616 — 굴림 순서 1d100 → 1d20 → mrand(5,8) → mdice → 1d100', () => {
    const spy = spyRng([40, 16, 6, 5, 51])
    expect(rollSkillChance(spy.rng, 70)).toBe(true)
    expect(rollSkillHit(spy.rng, 16)).toBe(true)
    expect(bashBefuddleDuration(spy.rng)).toBe(6)
    expect(
      bashDamage(spy.rng, { weapon: d6, selfDice: self, attackerClass: 4, targetHp: 60 }),
    ).toEqual({
      damage: 21,
      ledgerAmount: 21,
    })
    expect(spy.calls).toEqual([
      [1, 100],
      [1, 20],
      [5, 8],
      [1, 6],
      [1, 100],
    ])
  })
})

describe('차기 피해 (command8.c:1282-1317)', () => {
  it('command8.c:1286 — mdice(자기)*8, 무기 없음', () => {
    const spy = spyRng([2, 3])
    expect(kickDamage(spy.rng, { ndice: 2, sdice: 3, pdice: 1 })).toBe(48)
    expect(spy.calls).toEqual([
      [1, 3],
      [1, 3],
    ])
  })

  it('command8.c:1282 — 굴림 순서 1d100 → 1d20 → mdice(자기)', () => {
    const spy = spyRng([50, 16, 2, 3])
    expect(rollSkillChance(spy.rng, 75)).toBe(true)
    expect(rollSkillHit(spy.rng, 16)).toBe(true)
    expect(kickDamage(spy.rng, { ndice: 2, sdice: 3, pdice: 6 })).toBe(88)
    expect(spy.calls).toEqual([
      [1, 100],
      [1, 20],
      [1, 3],
      [1, 3],
    ])
  })
})

describe('지속·상한·대기 간격', () => {
  it('command8.c:449 — 교란 지속: 권법가 mrand(6,9), 그 외 mrand(6,12)', () => {
    const barb = spyRng([9])
    expect(circleDuration(barb.rng, 2)).toBe(9)
    expect(barb.calls).toEqual([[6, 9]])
    const fighter = spyRng([12])
    expect(circleDuration(fighter.rng, 4)).toBe(12)
    expect(fighter.calls).toEqual([[6, 12]])
  })

  it('command8.c:632 — 맹공 혼동 지속 mrand(5,8)', () => {
    const spy = spyRng([8])
    expect(bashBefuddleDuration(spy.rng)).toBe(8)
    expect(spy.calls).toEqual([[5, 8]])
  })

  it.each([
    { line: 'command7.c:500', n: 40, cls: 10, expected: 40 },
    { line: 'command7.c:500', n: 40, cls: 11, expected: 1 },
    { line: 'command8.c:1291', n: 40, cls: 12, expected: 1 },
  ])('$line capCaretakerTarget(n, class $cls) → $expected', ({ n, cls, expected }) => {
    expect(capCaretakerTarget(n, cls)).toBe(expected)
  })

  it('command7.c:435 — 기습 대기 dexterity > 18 ? 1 : 2, 빗맞음 ×3', () => {
    expect(backstabInterval(18)).toBe(2)
    expect(backstabInterval(19)).toBe(1)
    expect(BACKSTAB_MISS_MULTIPLIER).toBe(3)
  })

  it('command8.c:463 — 교란 성공 2·실패 3, 맹공 1, 차기 2·명중 3', () => {
    expect(CIRCLE_INTERVAL_SUCCESS).toBe(2)
    expect(CIRCLE_INTERVAL_FAIL).toBe(3)
    expect(BASH_INTERVAL).toBe(1)
    expect(KICK_INTERVAL).toBe(2)
    expect(KICK_HIT_INTERVAL).toBe(3)
  })
})

describe('property', () => {
  const diceArb = fc.record({
    ndice: fc.integer({ min: 1, max: 4 }),
    sdice: fc.integer({ min: 1, max: 10 }),
    pdice: fc.integer({ min: 0, max: 6 }),
  })
  const seedsArb = fc.array(fc.nat({ max: 1000 }), { minLength: 1, maxLength: 12 })
  const sumFirst = (values: readonly number[], n: number, p: number): number =>
    values.slice(0, n).reduce((acc, v) => acc + v, p)

  it('기습: 도둑 피해 ∈ {2d, 3d}, 자객·≥무적 피해 = 5d', () => {
    fc.assert(
      fc.property(diceArb, fc.constantFrom(1, 8, 9, 10, 11, 12), seedsArb, (dice, cls, seeds) => {
        const { rng, returned } = foldRng(seeds)
        const damage = backstabDamage(rng, { dice, attackerClass: cls })
        const d = sumFirst(returned, dice.ndice, dice.pdice)
        if (cls === 8) expect([2 * d, 3 * d]).toContain(damage)
        else expect(damage).toBe(5 * d)
      }),
    )
  })

  it('맹공: 검사 피해 ≥ trunc(hp/4), 원장 ≤ hp, 무기 피해는 trunc(1.5d)의 보정 집합 안', () => {
    fc.assert(
      fc.property(
        diceArb,
        fc.constantFrom(2, 4, 9, 12),
        fc.integer({ min: 1, max: 5000 }),
        seedsArb,
        (dice, cls, hp, seeds) => {
          const { rng, returned } = foldRng(seeds)
          const { damage, ledgerAmount } = bashDamage(rng, {
            weapon: dice,
            selfDice: { ndice: 1, sdice: 1, pdice: 0 },
            attackerClass: cls,
            targetHp: hp,
          })
          const base = Math.trunc(1.5 * sumFirst(returned, dice.ndice, dice.pdice))
          expect(ledgerAmount).toBeLessThanOrEqual(hp)
          if (cls === 4) {
            expect(damage).toBeGreaterThanOrEqual(Math.trunc(hp / 4))
            expect([base, base * 3, Math.trunc(hp / 4)]).toContain(damage)
          } else if (cls === 2) {
            expect([base, Math.trunc(base * 1.5)]).toContain(damage)
          } else {
            expect(damage).toBe(base)
          }
        },
      ),
    )
  })

  it('차기: 피해 = 8d, [8(n+p), 8(n·s+p)] 안', () => {
    fc.assert(
      fc.property(diceArb, seedsArb, (dice, seeds) => {
        const { rng, returned } = foldRng(seeds)
        const damage = kickDamage(rng, dice)
        expect(damage).toBe(8 * sumFirst(returned, dice.ndice, dice.pdice))
        expect(damage).toBeGreaterThanOrEqual(8 * (dice.ndice + dice.pdice))
        expect(damage).toBeLessThanOrEqual(8 * (dice.ndice * dice.sdice + dice.pdice))
      }),
    )
  })

  const attackerArb = fc.record({
    level: fc.integer({ min: 1, max: 200 }),
    dexterity: fc.integer({ min: 0, max: 63 }),
    effectiveStrength: fc.integer({ min: 0, max: 63 }),
    class: fc.integer({ min: 1, max: 12 }),
    blind: fc.boolean(),
  })
  const targetArb = fc.record({
    kind: fc.constantFrom<'monster' | 'player'>('monster', 'player'),
    level: fc.integer({ min: 1, max: 200 }),
    dexterity: fc.integer({ min: 0, max: 63 }),
    flags: fc.constantFrom(ZERO, bit(14), bit(44), F_SET(bit(14), 44)),
  })

  it('세 성공률은 상한(교란 80·맹공 85·차기 85)을 넘지 않는다', () => {
    fc.assert(
      fc.property(attackerArb, targetArb, (a, t) => {
        expect(circleChance(a, t)).toBeLessThanOrEqual(80)
        expect(bashChance(a, t)).toBeLessThanOrEqual(85)
        expect(kickChance(a, t)).toBeLessThanOrEqual(85)
      }),
    )
  })

  it('MNOCIR 대상 또는 실명 공격자의 교란 성공률은 항상 1', () => {
    fc.assert(
      fc.property(attackerArb, targetArb, (a, t) => {
        expect(circleChance({ ...a, blind: true }, t)).toBe(1)
        expect(circleChance(a, { ...t, flags: F_SET(t.flags, 44) })).toBe(1)
      }),
    )
  })
})
