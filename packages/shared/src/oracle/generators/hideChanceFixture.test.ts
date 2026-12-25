import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { goldenFixtureSchema } from '../types.js'
import { buildCases, buildFixture, writeFixtureFile } from './hideChanceFixture.js'

/**
 * hideChanceFixture 생성기 테스트 — buildCases/buildFixture/writeFixtureFile + 체크인 json 검증.
 *
 * SUT(hideSucceeds) approve는 server가 담당한다(shared는 server import 불가). 여기서는 생성기의 독립
 * 옮겨 적기가 command5.c:765-796 식을 맞게 옮겼는지 손계산 값으로 lock한다.
 */

const FIXED_CLOCK = (): Date => new Date('2026-12-09T00:00:00.000Z')

// 특정 입력의 케이스를 찾는다.
function findCase(class_: number, level: number, dexBonus: number, blind: boolean, n: number) {
  return buildCases().find(
    (c) =>
      c.input.class === class_ &&
      c.input.level === level &&
      c.input.dexBonus === dexBonus &&
      c.input.blind === blind &&
      c.input.n === n,
  )
}

describe('hideChanceFixture — buildCases 손계산 lock(anti-tautology)', () => {
  it('THIEF L5 B2 → chance=5+6*trunc(8/4)+3*2=23: n=23 성공, n=24 실패', () => {
    expect(findCase(8, 5, 2, false, 23)?.expected).toBe(true)
    expect(findCase(8, 5, 2, false, 24)?.expected).toBe(false)
  })

  it('ASSASSIN·CARETAKER·SUB_DM·DM L5 B2 → 23 경계(THIEF와 같은 식)', () => {
    for (const cls of [1, 10, 11, 12]) {
      expect(findCase(cls, 5, 2, false, 23)?.expected).toBe(true)
      expect(findCase(cls, 5, 2, false, 24)?.expected).toBe(false)
    }
  })

  it('RANGER L5 B2 → chance=5+10*2+6=31: n=31 성공, n=32 실패', () => {
    expect(findCase(7, 5, 2, false, 31)?.expected).toBe(true)
    expect(findCase(7, 5, 2, false, 32)?.expected).toBe(false)
  })

  it('FIGHTER·MAGE·INVINCIBLE L5 B2 → chance=5+2*2+6=15: n=15 성공, n=16 실패', () => {
    for (const cls of [4, 5, 9]) {
      expect(findCase(cls, 5, 2, false, 15)?.expected).toBe(true)
      expect(findCase(cls, 5, 2, false, 16)?.expected).toBe(false)
    }
  })

  it('THIEF L100 B7 → 5+6*25+21=176이 상한 90으로: n=90 성공, n=91 실패', () => {
    expect(findCase(8, 100, 7, false, 90)?.expected).toBe(true)
    expect(findCase(8, 100, 7, false, 91)?.expected).toBe(false)
  })

  it('RANGER L100 B7 → 5+10*25+21=276(상한 없음): n=100 성공', () => {
    expect(findCase(7, 100, 7, false, 100)?.expected).toBe(true)
  })

  it('그 밖(FIGHTER) L160 B7 → 5+2*40+21=106이 상한 90으로: n=90 성공, n=91 실패', () => {
    expect(findCase(4, 160, 7, false, 90)?.expected).toBe(true)
    expect(findCase(4, 160, 7, false, 91)?.expected).toBe(false)
  })

  it('실명 RANGER L100 B7 → 클래스 식 뒤 MIN(chance,20)=20: n=20 성공, n=21 실패', () => {
    expect(findCase(7, 100, 7, true, 20)?.expected).toBe(true)
    expect(findCase(7, 100, 7, true, 21)?.expected).toBe(false)
  })

  it('실명 FIGHTER L1 B0 → chance=7 유지(20보다 작음): n=7 성공, n=8 실패', () => {
    expect(findCase(4, 1, 0, true, 7)?.expected).toBe(true)
    expect(findCase(4, 1, 0, true, 8)?.expected).toBe(false)
  })

  it('B=-4 FIGHTER L1 → chance=5+2-12=-5(음수): n=1도 실패', () => {
    expect(findCase(4, 1, -4, false, 1)?.expected).toBe(false)
  })
})

describe('hideChanceFixture — buildFixture', () => {
  it('goldenFixtureSchema를 통과하고 fn/method/source가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('hide_chance')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toBe('command5.c:765-796')
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    expect(buildFixture(FIXED_CLOCK).oracle.generatedAt).toBe('2026-12-09T00:00:00.000Z')
  })
})

describe('hideChanceFixture — writeFixtureFile', () => {
  it('pretty JSON을 기록하고 재로드 시 스키마를 통과한다', () => {
    const path = join(tmpdir(), `hide_chance.test.${process.pid}.json`)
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

describe('체크인된 hide_chance.json 골든 fixture', () => {
  it('goldenFixtureSchema를 통과하고 manual 오라클이며 생성기 케이스와 같다', () => {
    const url = new URL('../fixtures/hide_chance.json', import.meta.url)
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
