import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import { buildCases, buildFixture, oracleProfic, writeFixtureFile } from './proficFixture.js'

const FIXED_CLOCK = (): Date => new Date('2026-12-23T00:00:00.000Z')

describe('proficFixture — oracleProfic 독립 옮겨 적기', () => {
  it('누적값 0이면 0이다', () => {
    expect(oracleProfic(4, 0)).toBe(0)
  })

  it.each([
    [4, 20],
    [2, 6],
    [8, 4],
    [6, 3],
    [5, 1],
  ])('직업 %i의 시작값 1024 → %i', (cls, expected) => {
    expect(oracleProfic(cls, 1024)).toBe(expected)
  })

  it('원본 표의 어긋난 두 값 5076·3939232를 그대로 쓴다', () => {
    expect(oracleProfic(3, 5075)).toBe(29)
    expect(oracleProfic(3, 5076)).toBe(30)
    expect(oracleProfic(3, 3939231)).toBe(99)
    expect(oracleProfic(3, 3939232)).toBe(100)
  })

  it('5억 직전은 109, 5억 이상은 110이다', () => {
    expect(oracleProfic(4, 499999999)).toBe(109)
    expect(oracleProfic(4, 500000000)).toBe(110)
    expect(oracleProfic(4, 500000001)).toBe(110)
  })

  it('원본 표에 없는 직업은 던진다', () => {
    expect(() => oracleProfic(13, 0)).toThrow('원본 표에 없는 직업: 13')
  })
})

describe('proficFixture — buildCases', () => {
  it('직업 1~12마다 0, 임계 열 개의 바로 앞·경계, 5억 직전·5억·5억 초과를 담는다', () => {
    const cases = buildCases()

    for (let cls = 1; cls <= 12; cls += 1) {
      const own = cases.filter((c) => c.input.class === cls)
      expect(own.map((c) => c.input.value)).toHaveLength(24)
      expect(own[0]).toMatchObject({ input: { value: 0 }, expected: 0 })
      expect(own.at(-1)).toMatchObject({ input: { value: 500000001 }, expected: 110 })
      // 임계값에 닿으면 10의 배수, 바로 앞은 그보다 1 작다.
      for (let i = 1; i <= 11; i += 1) {
        expect(own[2 * i - 1]?.expected).toBe(10 * i - 1)
        expect(own[2 * i]?.expected).toBe(10 * i)
      }
    }
    expect(cases).toHaveLength(12 * 24)
  })
})

describe('proficFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('profic')
    expect(fixture.oracle.method).toBe('manual')
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    expect(buildFixture(FIXED_CLOCK).oracle.generatedAt).toBe('2026-12-23T00:00:00.000Z')
  })
})

describe('proficFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `profic.test.${process.pid}.json`)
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

describe('체크인된 profic.json fixture', () => {
  it('생성기 출력과 같다', () => {
    const url = new URL('../fixtures/profic.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))

    expect(parsed).toEqual(buildFixture(FIXED_CLOCK))
  })
})
