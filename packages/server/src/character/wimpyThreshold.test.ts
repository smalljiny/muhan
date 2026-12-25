import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { approve, goldenFixtureSchema, type Character } from 'shared'
import {
  WIMPY_DEFAULT_THRESHOLD,
  WIMPY_MIN_THRESHOLD,
  resolveWimpyThreshold,
} from './wimpyThreshold.js'
import { setWimpy } from './personalityFlags.js'
import { CURRENT_CHARACTER_SCHEMA_VERSION } from '../repo/characterBackfill.js'

/**
 * 도망수치 해석 테스트 — 오라클 `set()`(command5.c:937-942)의 `설정 도망수치 [N]`.
 * 1·생략 → 10, i386 `short` 잘림(`mstruct.h:201-202` WIMPYVALUE = carry[0]), 최소 2.
 */

function makeCharacter(): Character {
  return {
    _id: 'c-1',
    name: '테스토스',
    class: 1,
    race: 1,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 1,
    hpCurrent: 20,
    mpCurrent: 20,
    level: 10,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: CURRENT_CHARACTER_SCHEMA_VERSION,
    accountId: 'a-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
  }
}

describe('상수 — 원본 리터럴', () => {
  it('기본값 10, 하한 2', () => {
    expect(WIMPY_DEFAULT_THRESHOLD).toBe(10)
    expect(WIMPY_MIN_THRESHOLD).toBe(2)
  })
})

describe('resolveWimpyThreshold — 대표 행', () => {
  it('생략·1 → 10', () => {
    expect(resolveWimpyThreshold()).toBe(10)
    expect(resolveWimpyThreshold(1)).toBe(10)
  })

  it('0·음수 → 2, 30 → 30', () => {
    expect(resolveWimpyThreshold(0)).toBe(2)
    expect(resolveWimpyThreshold(-5)).toBe(2)
    expect(resolveWimpyThreshold(30)).toBe(30)
  })

  it('short 잘림 — 32768 → 2, 65566 → 30, −65506 → 30', () => {
    expect(resolveWimpyThreshold(32768)).toBe(2)
    expect(resolveWimpyThreshold(65566)).toBe(30)
    expect(resolveWimpyThreshold(-65506)).toBe(30)
  })
})

describe('resolveWimpyThreshold — property(32비트 정수 전 범위)', () => {
  it('결과는 2 ~ 32767 정수이고 setWimpy가 던지지 않는다', () => {
    const base = makeCharacter()
    fc.assert(
      fc.property(fc.integer({ min: -2147483648, max: 2147483647 }), (value) => {
        const result = resolveWimpyThreshold(value)
        expect(Number.isInteger(result)).toBe(true)
        expect(result).toBeGreaterThanOrEqual(2)
        expect(result).toBeLessThanOrEqual(32767)
        expect(() => setWimpy(base, result)).not.toThrow()
      }),
    )
  })
})

describe('체크인된 wimpy_threshold.json 골든 fixture', () => {
  // 크로스 패키지 읽기: fixture는 shared 소유, SUT resolveWimpyThreshold는 server 소유.
  const loadFixture = () => {
    const url = new URL('../../../shared/src/oracle/fixtures/wimpy_threshold.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('wimpy_threshold.json 스키마 실패')
    return result.data as Parameters<typeof approve>[0]
  }

  it('goldenFixtureSchema를 통과하고 manual 오라클이며 16행이다', () => {
    const fixture = loadFixture()
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.cases).toHaveLength(16)
  })

  it('approve가 resolveWimpyThreshold SUT로 전 케이스를 throw 없이 통과한다', () => {
    // anti-tautology: expected는 wimpyThresholdFixture.ts의 독립 옮겨 적기, SUT는 wimpyThreshold.ts 구현.
    // value null은 인자 생략 호출로 옮긴다.
    const fixture = loadFixture()
    const sut = (input: unknown): unknown => {
      const { value } = input as { value: number | null }
      return value === null ? resolveWimpyThreshold() : resolveWimpyThreshold(value)
    }
    expect(() => approve(fixture, sut)).not.toThrow()
  })
})
