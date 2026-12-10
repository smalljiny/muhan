import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import { buildCases, buildFixture, writeFixtureFile } from './wimpyThresholdFixture.js'

/**
 * wimpyThresholdFixture 생성기 테스트 — buildCases/buildFixture/writeFixtureFile + 체크인 json 검증.
 *
 * SUT(resolveWimpyThreshold) approve는 server가 담당한다(shared는 server import 불가). 여기서는
 * 생성기의 독립 옮겨 적기가 command5.c:937-942 해석(1·생략 → 10, short 잘림, 최소 2)을 맞게
 * 옮겼는지 손계산 값으로 lock한다.
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-09T00:00:00.000Z')

// 입력 value(null = 인자 생략)의 케이스를 찾는다.
function findCase(value: number | null) {
  return buildCases().find((c) => c.input.value === value)
}

describe('wimpyThresholdFixture — buildCases 손계산 lock(anti-tautology)', () => {
  it('생략(val[1] = 1) → 10', () => {
    expect(findCase(null)?.expected).toBe(10)
  })

  it('1 → 10(생략과 구별할 수 없다)', () => {
    expect(findCase(1)?.expected).toBe(10)
  })

  it('32768 → short −32768 → MAX 2', () => {
    expect(findCase(32768)?.expected).toBe(2)
  })

  it('65537 → val ≠ 1이라 10으로 바꾸지 않고 short 1 → MAX 2', () => {
    expect(findCase(65537)?.expected).toBe(2)
  })

  it('65566 → short 30', () => {
    expect(findCase(65566)?.expected).toBe(30)
  })

  it('−65506 → short 30', () => {
    expect(findCase(-65506)?.expected).toBe(30)
  })

  it('스펙 §3.2 표 16행을 모두 담는다', () => {
    expect(buildCases()).toHaveLength(16)
  })

  it('표의 나머지 행도 손계산 값과 같다', () => {
    const table: ReadonlyArray<readonly [number, number]> = [
      [0, 2],
      [-5, 2],
      [2, 2],
      [3, 3],
      [30, 30],
      [32767, 32767],
      [65535, 2],
      [65536, 2],
      [2147483647, 2],
      [-2147483648, 2],
    ]
    for (const [value, expected] of table) expect(findCase(value)?.expected).toBe(expected)
  })

  it('같은 입력 케이스가 중복되지 않고 모든 케이스에 note가 있다', () => {
    const cases = buildCases()
    expect(new Set(cases.map((c) => c.input.value)).size).toBe(cases.length)
    for (const c of cases) expect(c.note?.length ?? 0).toBeGreaterThan(0)
  })
})

describe('wimpyThresholdFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method/source가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('wimpy_threshold')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toBe('command5.c:937-942')
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    expect(buildFixture(FIXED_CLOCK).oracle.generatedAt).toBe('2026-12-09T00:00:00.000Z')
  })
})

describe('wimpyThresholdFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `wimpy_threshold.test.${process.pid}.json`)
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

describe('체크인된 wimpy_threshold.json 골든 fixture', () => {
  it('goldenFixtureSchema를 통과하고 manual 오라클이며 생성기 케이스와 같다', () => {
    const url = new URL('../fixtures/wimpy_threshold.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.cases).toHaveLength(16)
      expect(result.data.oracle.method).toBe('manual')
      expect(result.data.cases).toEqual(buildCases())
    }
  })
})
