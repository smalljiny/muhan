import { readFileSync } from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import { approve, goldenFixtureSchema } from 'shared'
import { CARETAKER, DM, INVINCIBLE, SUB_DM, THIEF } from './constants.js'
import {
  UP_DMG_CLASS_REJECT,
  UP_DMG_IN_USE_REJECT,
  canUseUpDmg,
  createUpDmgRng,
  upDmgChance,
  upDmgSucceeds,
  upDmgWaitMessage,
} from './upDmg.js'

/**
 * 잠력격발 순수 판정 테스트 — 오라클 `up_dmg()`(command9.c:196-254).
 * 자격 `:211`, 사용 중 `:216`, 대기 검사 `:224`(문구 `:225-226`), 성공률 `:230`, 굴림 `:232`.
 */

describe('canUseUpDmg — 무적 이상만 사용(command9.c:211)', () => {
  it('도둑(8)은 사용할 수 없다', () => {
    expect(canUseUpDmg(THIEF)).toBe(false)
  })

  it('무적(9)·초인(10)·11·12는 사용할 수 있다', () => {
    for (const cls of [INVINCIBLE, CARETAKER, SUB_DM, DM]) {
      expect(canUseUpDmg(cls)).toBe(true)
    }
  })
})

describe('거부 문구 상수 — 오라클 원문', () => {
  it('클래스·사용 중 거부 문구', () => {
    expect(UP_DMG_CLASS_REJECT).toBe('무적만 사용할 수 있는 기술입니다.')
    expect(UP_DMG_IN_USE_REJECT).toBe('당신은 지금 잠력격발을 사용중입니다.')
  })
})

describe('upDmgChance — min(85, L4*20 + dexBonus)(command9.c:230)', () => {
  it('레벨 4단위 경계와 민첩 보정', () => {
    expect(upDmgChance({ level: 4, dexBonus: 0 })).toBe(20)
    expect(upDmgChance({ level: 5, dexBonus: 0 })).toBe(40)
    expect(upDmgChance({ level: 1, dexBonus: -4 })).toBe(16)
  })

  it('상한 85 미달·정확·초과', () => {
    expect(upDmgChance({ level: 13, dexBonus: 4 })).toBe(84)
    expect(upDmgChance({ level: 13, dexBonus: 5 })).toBe(85)
    expect(upDmgChance({ level: 13, dexBonus: 7 })).toBe(85)
  })
})

describe('upDmgSucceeds — n <= chance면 성공(command9.c:232)', () => {
  it('n == chance는 성공, chance+1은 실패', () => {
    expect(upDmgSucceeds({ level: 13, dexBonus: 7 }, 85)).toBe(true)
    expect(upDmgSucceeds({ level: 13, dexBonus: 7 }, 86)).toBe(false)
  })
})

describe('upDmgWaitMessage — `%d분 %02d초 기다리세요.`(D9)', () => {
  it.each([
    [1200, '20분 00초 기다리세요.'],
    [1199, '19분 59초 기다리세요.'],
    [61, '1분 01초 기다리세요.'],
    [60, '1분 00초 기다리세요.'],
    [59, '0분 59초 기다리세요.'],
    [1, '0분 01초 기다리세요.'],
  ])('남은 %i초 → %s', (remaining, expected) => {
    expect(upDmgWaitMessage(remaining)).toBe(expected)
  })
})

describe('createUpDmgRng — mrand(1,100) 1회', () => {
  it('생성 시에는 굴리지 않고 호출마다 mrand(1, 100)을 정확히 1회 부른다', () => {
    const mrand = vi.fn((_min: number, _max: number) => 42)
    const rng = createUpDmgRng(mrand)
    expect(mrand).not.toHaveBeenCalled()
    expect(rng()).toBe(42)
    expect(mrand).toHaveBeenCalledTimes(1)
    expect(mrand).toHaveBeenCalledWith(1, 100)
  })
})

describe('체크인된 up_dmg_chance.json 골든 fixture', () => {
  // 크로스 패키지 읽기: fixture는 shared 소유, SUT upDmgSucceeds는 server 소유.
  const loadFixture = () => {
    const url = new URL('../../../shared/src/oracle/fixtures/up_dmg_chance.json', import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('up_dmg_chance.json 스키마 실패')
    return result.data as Parameters<typeof approve>[0]
  }

  it('goldenFixtureSchema를 통과하고 manual 오라클이다', () => {
    const fixture = loadFixture()
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.cases.length).toBeGreaterThan(0)
  })

  it('approve가 upDmgSucceeds SUT로 전 케이스를 throw 없이 통과한다', () => {
    // anti-tautology: expected는 upDmgChanceFixture.ts의 독립 옮겨 적기, SUT는 upDmg.ts 구현.
    const fixture = loadFixture()
    const sut = (input: unknown): unknown => {
      const c = input as { level: number; dexBonus: number; n: number }
      return upDmgSucceeds({ level: c.level, dexBonus: c.dexBonus }, c.n)
    }
    expect(() => approve(fixture, sut)).not.toThrow()
  })
})
