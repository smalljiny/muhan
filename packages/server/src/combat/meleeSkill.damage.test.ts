import { describe, it, expect } from 'vitest'
import {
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
} from './meleeSkill.js'
import { spyRng } from './dice.testutil.js'

/**
 * 직업 전투 기술의 피해·지속·상한·대기 간격 — 원본 command7.c:342-522(기습)·command8.c:340-477(교란)·
 * 487-703(맹공)·1157-1336(차기) 대조. 기대값은 원문에서 손으로 계산한 리터럴이다(구현 상수 import 금지).
 * 자격·성공률·명중은 meleeSkill.test.ts, property는 meleeSkill.property.test.ts가 맡는다.
 * 클래스 번호: 1 자객 · 2 권법가(BARBARIAN) · 3 성직자 · 4 검사(FIGHTER) · 5 마법사 · 6 성기사 ·
 * 7 레인저 · 8 도둑 · 9 무적 · 10 운영진 · 11 부운영자 · 12 운영자.
 */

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
