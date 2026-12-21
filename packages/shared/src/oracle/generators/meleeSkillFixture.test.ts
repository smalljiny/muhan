import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import {
  MELEE_SKILL_ORACLE,
  buildCases,
  buildFixture,
  writeFixtureFile,
  type MeleeSkillOracle,
} from './meleeSkillFixture.js'

/**
 * meleeSkillFixture 생성기 테스트 — 손계산 lock·`+1` 음성 대조·buildFixture·writeFixtureFile·체크인 json.
 *
 * SUT(server `combat/meleeSkill.ts`) approve는 server `combat/meleeSkill.fixture.test.ts`가 맡는다.
 * 여기서는 생성기의 독립 옮겨 적기가 원본 식을 맞게 옮겼는지 손계산 값으로 lock한다.
 * bonus: 3 → −3, 10 → 0, 14 → 1, 17 → 2, 20 → 3, 24 → 4. circle: L1 → 1, L5 → 2, L40 → 10.
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-21T00:00:00.000Z')

/** 손계산 lock — note(케이스 식별자) → 기대값. 행마다 원본 줄 번호. */
const LOCKS: readonly { line: string; note: string; expected: unknown }[] = [
  // 교란 — command8.c:430-436
  { line: 'command8.c:430', note: 'circle base', expected: 52 }, // 50 + 0 + (1−0)*2
  { line: 'command8.c:434', note: 'circle cap', expected: 80 }, // 50 + 90 + 6 = 146 → 80
  { line: 'command8.c:432', note: 'circle munded monster', expected: 43 }, // 52 − (5 + 2*2)
  { line: 'command8.c:432', note: 'circle munded player', expected: 52 }, // 사람은 감산 없음
  { line: 'command8.c:434', note: 'circle munded cap', expected: 80 }, // 146 − 7 = 139 → 80
  { line: 'command8.c:430', note: 'circle negative', expected: -54 }, // 50 − 90 + (−3−4)*2
  { line: 'command8.c:435', note: 'circle nocir monster', expected: 1 },
  { line: 'command8.c:435', note: 'circle nocir player', expected: 1 },
  { line: 'command8.c:435', note: 'circle blind', expected: 1 },
  // 맹공 — command8.c:608-614
  { line: 'command8.c:608', note: 'bash fighter', expected: 58 }, // 50 + 0 + 2*3 + 1*2
  { line: 'command8.c:611', note: 'bash barbarian', expected: 63 }, // 58 + 5
  { line: 'command8.c:611', note: 'bash transcend', expected: 58 }, // class 10은 맹공 가산 없음
  { line: 'command8.c:612', note: 'bash cap', expected: 85 }, // 50 + 90 + 9 + 6 + 5 = 160 → 85
  { line: 'command8.c:608', note: 'bash negative', expected: -63 }, // 50 − 90 − 9 − 14
  { line: 'command8.c:614', note: 'bash blind', expected: 20 }, // min(20, 58)
  { line: 'command8.c:614', note: 'bash blind negative', expected: -63 }, // min(20, −63)
  // 차기 — command8.c:1273-1280
  { line: 'command8.c:1276', note: 'kick barbarian', expected: 63 }, // 58 + 5
  { line: 'command8.c:1277', note: 'kick transcend', expected: 63 }, // class 10: 58 + 5
  { line: 'command8.c:1277', note: 'kick invincible', expected: 58 }, // class 9는 `>` 아님
  { line: 'command8.c:1278', note: 'kick cap', expected: 85 }, // 160 → 85
  { line: 'command8.c:1273', note: 'kick negative', expected: -58 }, // −63 + 5
  { line: 'command8.c:1280', note: 'kick blind', expected: 20 },
  // 기습 — command7.c:481-488, 주사위 2d4+1 굴림 3·4 → 8
  { line: 'command7.c:486', note: 'backstab thief r20', expected: 16 }, // 8 × trunc(20/10)
  { line: 'command7.c:486', note: 'backstab thief r29', expected: 16 }, // 8 × 2
  { line: 'command7.c:486', note: 'backstab thief r30', expected: 24 }, // 8 × 3
  { line: 'command7.c:486', note: 'backstab thief r35', expected: 24 }, // 8 × 3
  { line: 'command7.c:488', note: 'backstab assassin', expected: 40 }, // 8 × 5
  { line: 'command7.c:488', note: 'backstab invincible', expected: 40 },
  { line: 'command7.c:488', note: 'backstab class 12', expected: 40 },
  // 맹공 피해 — command8.c:636-660
  { line: 'command8.c:637', note: 'bash weapon even', expected: { damage: 12, ledgerAmount: 12 } }, // trunc(8*1.5)
  { line: 'command8.c:637', note: 'bash weapon odd', expected: { damage: 7, ledgerAmount: 7 } }, // trunc(5*1.5)
  { line: 'command8.c:639', note: 'bash barehand', expected: { damage: 18, ledgerAmount: 18 } }, // (4+2)*3
  { line: 'command8.c:641', note: 'bash barbarian 51', expected: { damage: 10, ledgerAmount: 10 } }, // trunc(7*1.5)
  { line: 'command8.c:641', note: 'bash barbarian 50', expected: { damage: 7, ledgerAmount: 7 } },
  {
    line: 'command8.c:646',
    note: 'bash barbarian ledger hp',
    expected: { damage: 10, ledgerAmount: 5 },
  },
  { line: 'command8.c:643', note: 'bash fighter 51', expected: { damage: 54, ledgerAmount: 54 } }, // 18*3
  {
    line: 'command8.c:660',
    note: 'bash fighter 50 floor',
    expected: { damage: 25, ledgerAmount: 18 },
  }, // max(25, 18)
  {
    line: 'command8.c:660',
    note: 'bash fighter 51 ledger hp',
    expected: { damage: 54, ledgerAmount: 30 },
  },
  {
    line: 'command8.c:660',
    note: 'bash fighter low hp',
    expected: { damage: 18, ledgerAmount: 7 },
  }, // max(1, 18)
]

/** lock과 다른 케이스 수 — note가 없는 lock도 불일치로 센다. */
function lockMismatches(cases: ReturnType<typeof buildCases>): number {
  return LOCKS.filter((lock) => {
    const c = cases.find((x) => x.note === lock.note)
    return c === undefined || JSON.stringify(c.expected) !== JSON.stringify(lock.expected)
  }).length
}

describe('meleeSkillFixture — buildCases 손계산 lock(anti-tautology)', () => {
  it('note가 유일하고 모든 lock note가 케이스에 있다', () => {
    const notes = buildCases().map((c) => c.note)
    expect(new Set(notes).size).toBe(notes.length)
    for (const lock of LOCKS) expect(notes).toContain(lock.note)
  })

  it.each(LOCKS)('$line $note → $expected', ({ note, expected }) => {
    expect(buildCases().find((c) => c.note === note)?.expected).toEqual(expected)
  })

  it('세 성공률 각 3행 이상·기습 배수 4행·맹공 보정 행을 담는다', () => {
    const count = (op: string) => buildCases().filter((c) => c.input.op === op).length
    expect(count('circle_chance')).toBeGreaterThanOrEqual(3)
    expect(count('bash_chance')).toBeGreaterThanOrEqual(3)
    expect(count('kick_chance')).toBeGreaterThanOrEqual(3)
    expect(count('backstab_damage')).toBeGreaterThanOrEqual(4)
    expect(count('bash_damage')).toBeGreaterThanOrEqual(6)
  })
})

describe('meleeSkillFixture — +1 음성 대조', () => {
  // 옮겨 적기 식 하나에 1을 더하면 그 식의 lock이 깨져야 lock이 식을 실제로 고정한다.
  const mutants: [string, MeleeSkillOracle][] = [
    [
      'circle_chance',
      { ...MELEE_SKILL_ORACLE, circleChance: (i) => MELEE_SKILL_ORACLE.circleChance(i) + 1 },
    ],
    [
      'bash_chance',
      { ...MELEE_SKILL_ORACLE, bashChance: (i) => MELEE_SKILL_ORACLE.bashChance(i) + 1 },
    ],
    [
      'kick_chance',
      { ...MELEE_SKILL_ORACLE, kickChance: (i) => MELEE_SKILL_ORACLE.kickChance(i) + 1 },
    ],
    [
      'backstab_damage',
      { ...MELEE_SKILL_ORACLE, backstabDamage: (i) => MELEE_SKILL_ORACLE.backstabDamage(i) + 1 },
    ],
    [
      'bash_damage',
      {
        ...MELEE_SKILL_ORACLE,
        bashDamage: (i) => {
          const r = MELEE_SKILL_ORACLE.bashDamage(i)
          return { ...r, damage: r.damage + 1 }
        },
      },
    ],
  ]

  it.each(mutants)('%s 식 +1 → lock이 깨진다', (op, oracle) => {
    const expectedBreaks = LOCKS.filter(
      (l) => buildCases().find((c) => c.note === l.note)?.input.op === op,
    )
    expect(expectedBreaks.length).toBeGreaterThan(0)
    expect(lockMismatches(buildCases(oracle))).toBe(expectedBreaks.length)
  })
})

describe('meleeSkillFixture — 굴림 목록 검증', () => {
  // 도둑 기습 2d4+1 — 원본 굴림 순서 mdice(1d4, 1d4) → mrand(20,35), 3개.
  const thief = (rolls: number[]) => () =>
    MELEE_SKILL_ORACLE.backstabDamage({
      op: 'backstab_damage',
      dice: { ndice: 2, sdice: 4, pdice: 1 },
      attackerClass: 8,
      rolls,
    })

  it('굴림이 모자라거나 남으면 throw한다', () => {
    expect(thief([3, 4])).toThrow(/소진/)
    expect(thief([3, 4, 20, 1])).toThrow(/남은 굴림/)
    expect(thief([3, 4, 20])()).toBe(16)
  })

  it('범위 밖 굴림은 throw한다 — 도둑 배수 mrand(20,35)', () => {
    expect(thief([3, 4, 19])).toThrow(/범위/)
    expect(thief([3, 5, 20])).toThrow(/범위/)
  })
})

describe('meleeSkillFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('melee_skill')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.generatedAt).toBe('2026-12-21T00:00:00.000Z')
  })
})

describe('meleeSkillFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과하며 케이스가 같다', () => {
    const path = join(tmpdir(), `melee_skill.test.${process.pid}.json`)
    try {
      writeFixtureFile(path, buildFixture(FIXED_CLOCK))
      const raw = readFileSync(path, 'utf8')
      expect(raw).toContain('\n  ')
      const parsed: unknown = JSON.parse(raw)
      const result = goldenFixtureSchema.safeParse(parsed)
      expect(result.success).toBe(true)
      if (result.success) expect(result.data.cases).toEqual(buildCases())
    } finally {
      rmSync(path, { force: true })
    }
  })
})

describe('체크인된 melee_skill.json 골든 fixture', () => {
  it('goldenFixtureSchema를 통과하고 생성기 buildFixture 결과와 같다', () => {
    const url = new URL('../fixtures/melee_skill.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (result.success) {
      const fresh = buildFixture(() => new Date(result.data.oracle.generatedAt))
      expect(result.data).toEqual(fresh)
    }
  })
})
