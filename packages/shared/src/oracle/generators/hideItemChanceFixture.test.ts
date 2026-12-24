import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import { buildCases, buildFixture, writeFixtureFile } from './hideItemChanceFixture.js'

/**
 * hideItemChanceFixture 생성기 테스트 — 생성기의 독립 옮겨 적기가 command5.c:811-819 식을 맞게 옮겼는지
 * 손계산 값으로 고정한다. SUT(hideItemSucceeds) approve는 server가 맡는다(shared는 server import 불가).
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-24T00:00:00.000Z')

/** 특정 입력의 기대값을 찾는다. 케이스가 없으면 undefined다. */
function expectedOf(cls: number, level: number, dexBonus: number, n: number): boolean | undefined {
  return buildCases().find(
    ({ input }) =>
      input.class === cls && input.level === level && input.dexBonus === dexBonus && input.n === n,
  )?.expected
}

/** chance 경계 — n=chance 성공, n=chance+1 실패. */
function expectBoundary(cls: number, level: number, dexBonus: number, chance: number): void {
  const label = `class ${cls} L${level} B${dexBonus}`
  expect(expectedOf(cls, level, dexBonus, chance), `${label} n=${chance}`).toBe(true)
  expect(expectedOf(cls, level, dexBonus, chance + 1), `${label} n=${chance + 1}`).toBe(false)
}

describe('hideItemChanceFixture — buildCases 손계산 lock', () => {
  it('도둑·자객 L5 B2 → 10+5*2+5*2=30', () => {
    for (const cls of [8, 1]) expectBoundary(cls, 5, 2, 30)
  })

  it('포졸 L5 B2 → 5+9*2+3*2=29', () => {
    expectBoundary(7, 5, 2, 29)
  })

  it('그 밖과 초인 이상(9~12) L5 B2 → 5+3*2+3*2=17', () => {
    for (const cls of [4, 5, 9, 10, 11, 12]) expectBoundary(cls, 5, 2, 17)
  })

  it('(level+3)/4 몫은 L4까지 1, L5~L8은 2, L9부터 3이다', () => {
    const table = [
      { cls: 8, chances: [15, 20, 20, 25] },
      { cls: 7, chances: [14, 23, 23, 32] },
      { cls: 4, chances: [8, 11, 11, 14] },
    ]
    for (const { cls, chances } of table) {
      ;[4, 5, 8, 9].forEach((level, i) => expectBoundary(cls, level, 0, chances[i]!))
    }
  })

  it('도둑·자객·그 밖·초인 이상은 상한 90이다', () => {
    for (const cls of [8, 1, 4, 9, 10, 11, 12]) expectBoundary(cls, 160, 7, 90)
  })

  it('상한 바로 아래·위 — 도둑 85, 95→90, 그 밖 89, 92→90', () => {
    expectBoundary(8, 57, 0, 85)
    expectBoundary(8, 65, 0, 90)
    expectBoundary(4, 109, 0, 89)
    expectBoundary(4, 113, 0, 90)
  })

  it('포졸은 상한이 없다 — L37 B0 95, L100 B7 251은 n=100 성공', () => {
    expectBoundary(7, 37, 0, 95)
    expect(expectedOf(7, 100, 7, 100)).toBe(true)
  })

  it('음수 확률 — 도둑 -5, 그 밖 -4는 n=1도 실패하고 포졸은 2다', () => {
    expect(expectedOf(8, 1, -4, 1)).toBe(false)
    expect(expectedOf(4, 1, -4, 1)).toBe(false)
    expectBoundary(7, 1, -4, 2)
  })
})

describe('hideItemChanceFixture — buildFixture·writeFixtureFile', () => {
  it('goldenFixtureSchema를 통과하고 fn·method·source·generatedAt이 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('hide_item_chance')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toBe('command5.c:811-819')
    expect(fixture.oracle.generatedAt).toBe('2026-12-24T00:00:00.000Z')
  })

  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `hide_item_chance.test.${process.pid}.json`)
    try {
      writeFixtureFile(path, buildFixture(FIXED_CLOCK))
      const raw = readFileSync(path, 'utf8')
      expect(raw).toContain('\n  ')
      expect(goldenFixtureSchema.safeParse(JSON.parse(raw)).success).toBe(true)
    } finally {
      rmSync(path, { force: true })
    }
  })
})

describe('체크인된 hide_item_chance.json 골든 fixture', () => {
  it('생성기가 만든 내용과 같다', () => {
    const url = new URL('../fixtures/hide_item_chance.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    expect(parsed).toEqual(buildFixture(FIXED_CLOCK))
  })
})
