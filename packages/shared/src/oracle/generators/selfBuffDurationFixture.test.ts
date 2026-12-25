import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import { buildCases, buildFixture, writeFixtureFile } from './selfBuffDurationFixture.js'

/**
 * selfBuffDurationFixture 생성기 테스트 — buildCases/buildFixture/writeFixtureFile + 체크인 json 검증.
 *
 * SUT(selfBuffDuration) approve는 `progression/selfBuffs.test.ts`가 맡는다. 여기서는 생성기의 독립
 * 옮겨 적기가 command9.c 지속 식을 맞게 옮겼는지 손계산 값으로 lock한다.
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-21T00:00:00.000Z')

const SKILLS = ['haste', 'pray', 'power', 'accurate', 'meditate'] as const
const LEVELS = [1, 16, 17, 20, 21, 36, 37, 40] as const

// 특정 입력의 케이스를 찾는다.
function findCase(skill: string, level: number) {
  return buildCases().find((c) => c.input.skill === skill && c.input.level === level)
}

describe('selfBuffDurationFixture — buildCases 손계산 lock(anti-tautology)', () => {
  it('다섯 기술 × 레벨 1·16·17·20·21·36·37·40 = 40케이스, 중복 없음', () => {
    const cases = buildCases()
    expect(cases).toHaveLength(SKILLS.length * LEVELS.length)
    const keys = cases.map((c) => `${c.input.skill}/${c.input.level}`)
    expect(new Set(keys).size).toBe(keys.length)
    for (const skill of SKILLS)
      for (const level of LEVELS) expect(findCase(skill, level)).toBeDefined()
  })

  it('L1·L16 → circle 1·4 → 가산 0: 활보법·기공집결 120, 살기충전·참선 150', () => {
    for (const level of [1, 16]) {
      expect(findCase('haste', level)?.expected).toBe(120)
      expect(findCase('power', level)?.expected).toBe(120)
      expect(findCase('accurate', level)?.expected).toBe(150)
      expect(findCase('meditate', level)?.expected).toBe(150)
    }
  })

  it('L17·L20·L36 → circle 5·5·9 → +60: 180·210', () => {
    for (const level of [17, 20, 36]) {
      expect(findCase('haste', level)?.expected).toBe(180)
      expect(findCase('power', level)?.expected).toBe(180)
      expect(findCase('accurate', level)?.expected).toBe(210)
      expect(findCase('meditate', level)?.expected).toBe(210)
    }
  })

  it('L21 → circle trunc(24/4)=6 → +60: 180·210', () => {
    expect(findCase('haste', 21)?.expected).toBe(180)
    expect(findCase('accurate', 21)?.expected).toBe(210)
  })

  it('L37·L40 → circle 10 → +120: 240·270', () => {
    for (const level of [37, 40]) {
      expect(findCase('haste', level)?.expected).toBe(240)
      expect(findCase('power', level)?.expected).toBe(240)
      expect(findCase('accurate', level)?.expected).toBe(270)
      expect(findCase('meditate', level)?.expected).toBe(270)
    }
  })

  it('신원법은 모든 레벨에서 300이다', () => {
    for (const level of LEVELS) expect(findCase('pray', level)?.expected).toBe(300)
  })

  it('입력은 skill·level 두 키다', () => {
    for (const c of buildCases()) expect(Object.keys(c.input).sort()).toEqual(['level', 'skill'])
  })
})

describe('selfBuffDurationFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method/source가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('self_buff_duration')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toBe('command9.c:125-126·184·297-298·359-360·416-417')
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    expect(buildFixture(FIXED_CLOCK).oracle.generatedAt).toBe('2026-12-21T00:00:00.000Z')
  })
})

describe('selfBuffDurationFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `self_buff_duration.test.${process.pid}.json`)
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

describe('체크인된 self_buff_duration.json 골든 fixture', () => {
  it('goldenFixtureSchema를 통과하고 manual 오라클이며 생성기 케이스와 같다', () => {
    const url = new URL('../fixtures/self_buff_duration.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.oracle.method).toBe('manual')
      expect(result.data.cases).toEqual(buildCases())
    }
  })
})
