import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import { buildCases, buildFixture, writeFixtureFile } from './upDmgChanceFixture.js'

/**
 * upDmgChanceFixture 생성기 테스트 — buildCases/buildFixture/writeFixtureFile + 체크인 json 검증.
 *
 * SUT(upDmgSucceeds) approve는 server가 담당한다(shared는 server import 불가). 여기서는 생성기의 독립
 * 옮겨 적기가 command9.c:224-226 식을 맞게 옮겼는지 손계산 값으로 lock한다.
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-09T00:00:00.000Z')

// 특정 입력의 케이스를 찾는다.
function findCase(level: number, dexBonus: number, n: number) {
  return buildCases().find(
    (c) => c.input.level === level && c.input.dexBonus === dexBonus && c.input.n === n,
  )
}

describe('upDmgChanceFixture — buildCases 손계산 lock(anti-tautology)', () => {
  it('L1 B0 → chance=trunc(4/4)*20+0=20: n=20 성공, n=21 실패', () => {
    expect(findCase(1, 0, 20)?.expected).toBe(true)
    expect(findCase(1, 0, 21)?.expected).toBe(false)
  })

  it('L4 B0 → chance=trunc(7/4)*20=20(정수 나눗셈): n=20 성공, n=21 실패', () => {
    expect(findCase(4, 0, 20)?.expected).toBe(true)
    expect(findCase(4, 0, 21)?.expected).toBe(false)
  })

  it('L5 B0 → chance=trunc(8/4)*20=40: n=40 성공, n=41 실패', () => {
    expect(findCase(5, 0, 40)?.expected).toBe(true)
    expect(findCase(5, 0, 41)?.expected).toBe(false)
  })

  it('L13 B0 → chance=trunc(16/4)*20=80: n=80 성공, n=81 실패', () => {
    expect(findCase(13, 0, 80)?.expected).toBe(true)
    expect(findCase(13, 0, 81)?.expected).toBe(false)
  })

  it('L13 B4 → 84(상한 미달): n=84 성공, n=85 실패', () => {
    expect(findCase(13, 4, 84)?.expected).toBe(true)
    expect(findCase(13, 4, 85)?.expected).toBe(false)
  })

  it('L13 B5 → 85(정확히 상한): n=85 성공, n=86 실패', () => {
    expect(findCase(13, 5, 85)?.expected).toBe(true)
    expect(findCase(13, 5, 86)?.expected).toBe(false)
  })

  it('L13 B7 → 87이 상한 85로 잘림: n=85 성공, n=86 실패', () => {
    expect(findCase(13, 7, 85)?.expected).toBe(true)
    expect(findCase(13, 7, 86)?.expected).toBe(false)
    expect(findCase(13, 7, 87)).toBeUndefined()
  })

  it('L1 B-4 → chance=20-4=16: n=16 성공, n=17 실패', () => {
    expect(findCase(1, -4, 16)?.expected).toBe(true)
    expect(findCase(1, -4, 17)?.expected).toBe(false)
  })

  it('모든 chance에 n=1 성공·n=100 실패 케이스가 있다', () => {
    const inputs: ReadonlyArray<readonly [number, number]> = [
      [1, 0],
      [4, 0],
      [5, 0],
      [8, 0],
      [9, 0],
      [12, 0],
      [13, 0],
      [13, 4],
      [13, 5],
      [13, 7],
      [1, -4],
    ]
    for (const [level, dexBonus] of inputs) {
      expect(findCase(level, dexBonus, 1)?.expected).toBe(true)
      expect(findCase(level, dexBonus, 100)?.expected).toBe(false)
    }
  })

  it('입력에 클래스가 없다(식에 클래스가 쓰이지 않음)', () => {
    for (const c of buildCases())
      expect(Object.keys(c.input).sort()).toEqual(['dexBonus', 'level', 'n'])
  })

  it('같은 입력 케이스가 중복되지 않는다', () => {
    const keys = buildCases().map((c) => `${c.input.level}/${c.input.dexBonus}/${c.input.n}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('upDmgChanceFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method/source가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('up_dmg_chance')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toBe('command9.c:196-258')
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    expect(buildFixture(FIXED_CLOCK).oracle.generatedAt).toBe('2026-12-09T00:00:00.000Z')
  })
})

describe('upDmgChanceFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `up_dmg_chance.test.${process.pid}.json`)
    try {
      writeFixtureFile(path, buildFixture(FIXED_CLOCK))
      const raw = readFileSync(path, 'utf8')
      expect(raw).toContain('\n  ')
      const parsed: unknown = JSON.parse(raw)
      expect(goldenFixtureSchema.safeParse(parsed).success).toBe(true)
    } finally {
      rmSync(path, { force: true })
    }
  })
})

describe('체크인된 up_dmg_chance.json 골든 fixture', () => {
  it('goldenFixtureSchema를 통과하고 manual 오라클이며 생성기 케이스와 같다', () => {
    const url = new URL('../fixtures/up_dmg_chance.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.cases.length).toBeGreaterThan(0)
      expect(result.data.oracle.method).toBe('manual')
      expect(result.data.cases).toEqual(buildCases())
    }
  })
})
