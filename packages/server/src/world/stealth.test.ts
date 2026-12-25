import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { approve, goldenFixtureSchema } from 'shared'
import {
  ASSASSIN,
  CARETAKER,
  DM,
  FIGHTER,
  INVINCIBLE,
  MAGE,
  RANGER,
  SUB_DM,
  THIEF,
} from '../combat/constants.js'
import {
  HIDE_DURATION_SEC,
  STEALTH_CLASS,
  hideChance,
  hideItemChance,
  hideItemSucceeds,
  hideSucceeds,
  hideWaitInterval,
  isStealthMover,
  moveStealthChance,
  moveStealthOutcome,
  resolveMoveStealth,
} from './stealth.js'

/**
 * 은신 순수 판정 테스트 — hide 성공률(command5.c:765-796)·물건 숨기기 성공률(:811-819)·대기 간격(:753-763)·move 은신 분기
 * (command2.c:467-492).
 *
 * 계층 규약: stealth.ts는 combat/을 import하지 않고 클래스 상수를 로컬 사본으로 둔다. 이 테스트만
 * combat/constants.ts를 import해 사본 값이 같음을 단언한다(moveGates.ts MOVE_GATE_CLASS 선례).
 */

/** 호출 횟수를 세는 고정 굴림 seam. */
function countingRoll(n: number): { readonly roll: () => number; readonly calls: () => number } {
  let count = 0
  return {
    roll: () => {
      count += 1
      return n
    },
    calls: () => count,
  }
}

describe('STEALTH_CLASS — combat/constants.ts 사본 일치', () => {
  it('각 값이 combat 상수와 같다', () => {
    expect(STEALTH_CLASS).toEqual({
      ASSASSIN,
      RANGER,
      THIEF,
      INVINCIBLE,
      CARETAKER,
    })
  })
})

describe('HIDE_DURATION_SEC', () => {
  it('update_ply 만료 간격 300초(player.c:447-450)', () => {
    expect(HIDE_DURATION_SEC).toBe(300)
  })
})

describe('hideChance — 클래스 식과 실명 상한 순서', () => {
  it('THIEF L5 B2 → 5+6*2+3*2 = 23', () => {
    expect(hideChance({ class: THIEF, level: 5, dexBonus: 2, blind: false })).toBe(23)
  })

  it('RANGER는 상한이 없다 — L100 B7 → 5+10*25+21 = 276', () => {
    expect(hideChance({ class: RANGER, level: 100, dexBonus: 7, blind: false })).toBe(276)
  })

  it('그 밖(FIGHTER) L5 B2 → 5+2*2+6 = 15, 고레벨은 90 상한', () => {
    expect(hideChance({ class: FIGHTER, level: 5, dexBonus: 2, blind: false })).toBe(15)
    expect(hideChance({ class: MAGE, level: 160, dexBonus: 7, blind: false })).toBe(90)
  })

  it('ASSASSIN은 THIEF와 같은 식이다 — L5 B2 → 23, 고레벨은 90 상한', () => {
    expect(hideChance({ class: ASSASSIN, level: 5, dexBonus: 2, blind: false })).toBe(23)
    expect(hideChance({ class: ASSASSIN, level: 160, dexBonus: 7, blind: false })).toBe(90)
  })

  it.each([CARETAKER, SUB_DM, DM])(
    'class %i(≥ CARETAKER)는 THIEF 식이다 — L5 B2 → 23, 고레벨은 90 상한',
    (cls) => {
      expect(hideChance({ class: cls, level: 5, dexBonus: 2, blind: false })).toBe(23)
      expect(hideChance({ class: cls, level: 160, dexBonus: 7, blind: false })).toBe(90)
    },
  )

  it('INVINCIBLE(9)은 CARETAKER 경계 아래라 그 밖 식이다 — L5 B2 → 15', () => {
    expect(hideChance({ class: INVINCIBLE, level: 5, dexBonus: 2, blind: false })).toBe(15)
  })

  it('음수 bonus는 그대로 뺀다 — 하한 없이 음수 chance가 된다', () => {
    // THIEF L1 B-4 → 5 + 6*1 - 12 = -1, FIGHTER L1 B-4 → 5 + 2 - 12 = -5, RANGER L1 B-4 → 5 + 10 - 12 = 3
    expect(hideChance({ class: THIEF, level: 1, dexBonus: -4, blind: false })).toBe(-1)
    expect(hideChance({ class: FIGHTER, level: 1, dexBonus: -4, blind: false })).toBe(-5)
    expect(hideChance({ class: RANGER, level: 1, dexBonus: -4, blind: false })).toBe(3)
    // 음수 chance면 n = 1도 실패한다(mrand(1,100) <= chance가 거짓).
    expect(hideSucceeds({ class: THIEF, level: 1, dexBonus: -4, blind: false }, 1)).toBe(false)
  })

  it('실명이면 클래스 식 뒤에 20 상한 — RANGER 276 → 20, 7은 그대로', () => {
    expect(hideChance({ class: RANGER, level: 100, dexBonus: 7, blind: true })).toBe(20)
    expect(hideChance({ class: FIGHTER, level: 1, dexBonus: 0, blind: true })).toBe(7)
  })
})

describe('hideSucceeds', () => {
  it('n == chance면 성공, n == chance+1이면 실패', () => {
    const input = { class: THIEF, level: 5, dexBonus: 2, blind: false }
    expect(hideSucceeds(input, 23)).toBe(true)
    expect(hideSucceeds(input, 24)).toBe(false)
  })
})

describe('hideItemChance — 물건 숨기기 성공률(command5.c:811-819)', () => {
  it.each([THIEF, ASSASSIN])('class %i L5 B2 → 10+5*2+5*2 = 30, 고레벨은 90 상한', (cls) => {
    expect(hideItemChance({ class: cls, level: 5, dexBonus: 2 })).toBe(30)
    expect(hideItemChance({ class: cls, level: 160, dexBonus: 7 })).toBe(90)
  })

  it('RANGER는 상한이 없다 — L5 B2 → 5+9*2+6 = 29, L100 B7 → 5+9*25+21 = 251', () => {
    expect(hideItemChance({ class: RANGER, level: 5, dexBonus: 2 })).toBe(29)
    expect(hideItemChance({ class: RANGER, level: 100, dexBonus: 7 })).toBe(251)
  })

  it.each([0, FIGHTER, MAGE, INVINCIBLE, CARETAKER, SUB_DM, DM])(
    'class %i는 그 밖 식이다(초인 이상도 도둑 식이 아니다) — L5 B2 → 17, 고레벨은 90 상한',
    (cls) => {
      expect(hideItemChance({ class: cls, level: 5, dexBonus: 2 })).toBe(17)
      expect(hideItemChance({ class: cls, level: 160, dexBonus: 7 })).toBe(90)
    },
  )

  it('음수 bonus는 하한 없이 음수 확률이 되고 n = 1도 실패한다', () => {
    const input = { class: THIEF, level: 1, dexBonus: -4 }
    expect(hideItemChance(input)).toBe(-5)
    expect(hideItemSucceeds(input, 1)).toBe(false)
  })

  it('n == chance면 성공, n == chance+1이면 실패', () => {
    const input = { class: THIEF, level: 5, dexBonus: 2 }
    expect(hideItemSucceeds(input, 30)).toBe(true)
    expect(hideItemSucceeds(input, 31)).toBe(false)
  })
})

describe('hideWaitInterval — THIEF·ASSASSIN·RANGER 5초, 그 밖 15초', () => {
  it.each([ASSASSIN, RANGER, THIEF])('class %i → 5', (cls) => {
    expect(hideWaitInterval(cls)).toBe(5)
  })

  it.each([0, FIGHTER, INVINCIBLE, CARETAKER, SUB_DM, DM])('class %i → 15', (cls) => {
    expect(hideWaitInterval(cls)).toBe(15)
  })
})

describe('moveStealthChance·isStealthMover', () => {
  it('85 상한과 실명 20 상한', () => {
    expect(moveStealthChance({ level: 5, dexBonus: 2, blind: false })).toBe(23)
    expect(moveStealthChance({ level: 100, dexBonus: 7, blind: false })).toBe(85)
    expect(moveStealthChance({ level: 100, dexBonus: 7, blind: true })).toBe(20)
  })

  it('ASSASSIN·THIEF·class > INVINCIBLE만 자격이 있다', () => {
    expect([ASSASSIN, THIEF, CARETAKER, 11, 12].map(isStealthMover)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ])
    expect([0, FIGHTER, RANGER, INVINCIBLE].map(isStealthMover)).toEqual([
      false,
      false,
      false,
      false,
    ])
  })
})

describe('resolveMoveStealth — 굴림 호출 조건', () => {
  const base = { level: 5, dexBonus: 2, blind: false }

  it('비은신이면 roll을 부르지 않고 not-hidden', () => {
    const r = countingRoll(1)
    expect(resolveMoveStealth({ ...base, class: THIEF, hidden: false }, r.roll)).toBe('not-hidden')
    expect(r.calls()).toBe(0)
  })

  it.each([FIGHTER, RANGER, INVINCIBLE])(
    '자격 없는 class %i는 roll을 부르지 않고 lost-ineligible',
    (cls) => {
      const r = countingRoll(1)
      expect(resolveMoveStealth({ ...base, class: cls, hidden: true }, r.roll)).toBe(
        'lost-ineligible',
      )
      expect(r.calls()).toBe(0)
    },
  )

  it('자격이 있으면 roll을 정확히 1회 부른다 — 23 kept, 24 lost-roll', () => {
    const kept = countingRoll(23)
    expect(resolveMoveStealth({ ...base, class: THIEF, hidden: true }, kept.roll)).toBe('kept')
    expect(kept.calls()).toBe(1)

    const lost = countingRoll(24)
    expect(resolveMoveStealth({ ...base, class: ASSASSIN, hidden: true }, lost.roll)).toBe(
      'lost-roll',
    )
    expect(lost.calls()).toBe(1)
  })
})

describe('골든 fixture approve', () => {
  // shared/src/oracle/fixtures/는 패키지 exports 밖이라 import하지 못한다. spellFail.test.ts 관례대로
  // readFileSync로 디스크 데이터를 읽고 approve의 SUT만 server에서 소비한다.
  const loadFixture = (file: string) => {
    const url = new URL(`../../../shared/src/oracle/fixtures/${file}`, import.meta.url)
    const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
    const result = goldenFixtureSchema.safeParse(parsed)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error(`${file} 스키마 실패`)
    return result.data as Parameters<typeof approve>[0]
  }

  it('hide_chance.json — hideSucceeds가 전 케이스를 통과한다', () => {
    // anti-tautology: expected는 hideChanceFixture.ts의 독립 옮겨 적기, SUT는 stealth.ts 구현.
    const fixture = loadFixture('hide_chance.json')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.cases.length).toBeGreaterThan(0)
    const sut = (input: unknown): unknown => {
      const c = input as {
        class: number
        level: number
        dexBonus: number
        blind: boolean
        n: number
      }
      return hideSucceeds(c, c.n)
    }
    expect(() => approve(fixture, sut)).not.toThrow()
  })

  it('hide_item_chance.json — hideItemSucceeds가 전 케이스를 통과한다', () => {
    // anti-tautology: expected는 hideItemChanceFixture.ts의 독립 옮겨 적기, SUT는 stealth.ts 구현.
    const fixture = loadFixture('hide_item_chance.json')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.cases.length).toBeGreaterThan(0)
    const sut = (input: unknown): unknown => {
      const c = input as { class: number; level: number; dexBonus: number; n: number }
      return hideItemSucceeds(c, c.n)
    }
    expect(() => approve(fixture, sut)).not.toThrow()
  })

  it('move_stealth.json — moveStealthOutcome이 전 케이스를 통과한다', () => {
    const fixture = loadFixture('move_stealth.json')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.cases.length).toBeGreaterThan(0)
    const sut = (input: unknown): unknown => {
      const c = input as {
        class: number
        level: number
        dexBonus: number
        blind: boolean
        hidden: boolean
        n: number
      }
      return moveStealthOutcome(c, c.n)
    }
    expect(() => approve(fixture, sut)).not.toThrow()
  })
})
