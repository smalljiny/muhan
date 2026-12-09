import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import { buildCases, buildFixture, writeFixtureFile } from './moveStealthFixture.js'

/**
 * moveStealthFixture 생성기 테스트 — buildCases/buildFixture/writeFixtureFile + 체크인 json 검증.
 *
 * SUT(moveStealthOutcome) approve는 server가 담당한다(shared는 server import 불가). 여기서는 생성기의
 * 독립 옮겨 적기가 command2.c:467-492 은신 분기를 맞게 옮겼는지 손계산 값으로 lock한다.
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-09T00:00:00.000Z')

// 특정 입력의 케이스를 찾는다.
function findCase(
  class_: number,
  level: number,
  dexBonus: number,
  blind: boolean,
  hidden: boolean,
  n: number,
) {
  return buildCases().find(
    (c) =>
      c.input.class === class_ &&
      c.input.level === level &&
      c.input.dexBonus === dexBonus &&
      c.input.blind === blind &&
      c.input.hidden === hidden &&
      c.input.n === n,
  )
}

describe('moveStealthFixture — buildCases 손계산 lock(anti-tautology)', () => {
  it('THIEF L5 B2 은신 → chance=5+6*2+6=23: n=23 kept, n=24 lost-roll', () => {
    expect(findCase(8, 5, 2, false, true, 23)?.expected).toBe('kept')
    expect(findCase(8, 5, 2, false, true, 24)?.expected).toBe('lost-roll')
  })

  it('ASSASSIN·CARETAKER·SUB_DM·DM L5 B2 은신 → 23 경계', () => {
    for (const cls of [1, 10, 11, 12]) {
      expect(findCase(cls, 5, 2, false, true, 23)?.expected).toBe('kept')
      expect(findCase(cls, 5, 2, false, true, 24)?.expected).toBe('lost-roll')
    }
  })

  it('INVINCIBLE·RANGER·FIGHTER 은신 → n=1이어도 lost-ineligible(class > INVINCIBLE 아님)', () => {
    expect(findCase(9, 5, 2, false, true, 1)?.expected).toBe('lost-ineligible')
    expect(findCase(7, 5, 2, false, true, 1)?.expected).toBe('lost-ineligible')
    expect(findCase(4, 5, 2, false, true, 1)?.expected).toBe('lost-ineligible')
  })

  it('THIEF L100 B7 은신 → 176이 상한 85로: n=85 kept, n=86 lost-roll', () => {
    expect(findCase(8, 100, 7, false, true, 85)?.expected).toBe('kept')
    expect(findCase(8, 100, 7, false, true, 86)?.expected).toBe('lost-roll')
  })

  it('실명 THIEF L100 B7 은신 → MIN(20, 85)=20: n=20 kept, n=21 lost-roll', () => {
    expect(findCase(8, 100, 7, true, true, 20)?.expected).toBe('kept')
    expect(findCase(8, 100, 7, true, true, 21)?.expected).toBe('lost-roll')
  })

  it('비은신은 클래스와 무관하게 not-hidden', () => {
    expect(findCase(8, 5, 2, false, false, 1)?.expected).toBe('not-hidden')
    expect(findCase(7, 5, 2, false, false, 1)?.expected).toBe('not-hidden')
    expect(findCase(4, 5, 2, false, false, 1)?.expected).toBe('not-hidden')
  })
})

describe('moveStealthFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method/source가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('move_stealth')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toBe('command2.c:467-492')
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    expect(buildFixture(FIXED_CLOCK).oracle.generatedAt).toBe('2026-12-09T00:00:00.000Z')
  })
})

describe('moveStealthFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `move_stealth.test.${process.pid}.json`)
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

describe('체크인된 move_stealth.json 골든 fixture', () => {
  it('goldenFixtureSchema를 통과하고 manual 오라클이며 생성기 케이스와 같다', () => {
    const url = new URL('../fixtures/move_stealth.json', import.meta.url)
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
