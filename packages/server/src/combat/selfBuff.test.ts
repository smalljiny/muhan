import { describe, it, expect } from 'vitest'
import {
  SELF_BUFF_RULES,
  SELF_BUFF_SKILLS,
  StatIndex,
  bonusOf,
  effectiveStatsAt,
  type Character,
  type SelfBuffSkill,
} from 'shared'
import { makeCharacter as makeCharacterFixture } from '../world/characterFixtures.testutil.js'
import {
  ASSASSIN,
  BARBARIAN,
  CARETAKER,
  CLERIC,
  DM,
  FIGHTER,
  INVINCIBLE,
  MAGE,
  PALADIN,
  RANGER,
  THIEF,
} from './constants.js'
import { upDmgChance, upDmgWaitMessage } from './upDmg.js'
import {
  SELF_BUFF_CLASS_REJECT,
  SELF_BUFF_IN_USE_REJECT,
  SELF_BUFF_NO_WEAPON_REJECT,
  judgeSelfBuff,
} from './selfBuff.js'

/**
 * 자기 강화 기술 순수 판정 — 오라클 `command9.c:89-429`(haste·pray·power·accurate·meditate).
 * 판정 순서 클래스 → 사용 중 → (살기충전) 무기 → 대기(스펙 §1.1.1), 성공률은 `upDmgChance`(D7).
 */

const NOW = 10_000
const LEVEL = 5
/** dex·piety 17 → bonus 2. L5 chance = min(85, trunc(8/4)*20 + 2) = 42. */
const STAT_B2 = 17

/** 기술마다 허용 클래스 하나 — 기본 통과 입력에 쓴다. */
const ALLOWED: Readonly<Record<SelfBuffSkill, number>> = {
  haste: RANGER,
  pray: CLERIC,
  power: FIGHTER,
  accurate: ASSASSIN,
  meditate: PALADIN,
}

function makeCharacter(over: Partial<Character> = {}): Character {
  return makeCharacterFixture({
    _id: 'char-sb',
    class: RANGER,
    level: LEVEL,
    stats: [10, STAT_B2, 10, 10, STAT_B2],
    ...over,
  })
}

function judge(
  skill: SelfBuffSkill,
  over: Partial<Character> = {},
  opts: { hasWeapon?: boolean; now?: number } = {},
) {
  return judgeSelfBuff({
    skill,
    character: makeCharacter({ class: ALLOWED[skill], ...over }),
    hasWeapon: opts.hasWeapon ?? true,
    now: opts.now ?? NOW,
  })
}

describe('거부 문구 상수 — 오라클 원문(스펙 §1.1.1 문구 표)', () => {
  it('클래스 거부 문구', () => {
    expect(SELF_BUFF_CLASS_REJECT).toEqual({
      haste: '포졸만 사용할 수 있는 기술입니다.',
      pray: '불제자와 무사만이 신께 기원할 수 있습니다.',
      power: '검사만 사용할 수 있는 기술입니다.',
      accurate: '자객 도둑만 사용할 수 있는 기술입니다.',
      meditate: '무사 불제자만 사용할 수 있는 기술입니다.',
    })
  })

  it('사용 중 문구', () => {
    expect(SELF_BUFF_IN_USE_REJECT).toEqual({
      haste: '당신은 지금 활보법을 사용중입니다.',
      pray: '당신은 이미 신에게 빌었습니다.',
      power: '당신은 지금 기공집결을 사용중입니다.',
      accurate: '당신은 지금 살기충전을 사용중입니다.',
      meditate: '당신은 벌써 참선을 했습니다.',
    })
  })

  it('무기 없음 문구', () => {
    expect(SELF_BUFF_NO_WEAPON_REJECT).toBe('장비하고 있는 무기가 없습니다!')
  })
})

describe('judgeSelfBuff — 클래스 표(class >= INVINCIBLE 통과)', () => {
  const TABLE: ReadonlyArray<readonly [SelfBuffSkill, readonly number[]]> = [
    ['haste', [RANGER]],
    ['pray', [CLERIC, PALADIN]],
    ['power', [FIGHTER]],
    ['accurate', [ASSASSIN, THIEF]],
    ['meditate', [PALADIN, CLERIC]],
  ]
  const ALL_CLASSES = [ASSASSIN, BARBARIAN, CLERIC, FIGHTER, MAGE, PALADIN, RANGER, THIEF]

  it.each(TABLE)('%s는 허용 클래스만 통과하고 나머지는 클래스 거부다', (skill, allowed) => {
    for (const cls of ALL_CLASSES) {
      const result = judge(skill, { class: cls })
      if (allowed.includes(cls)) {
        expect(result.kind, `class ${cls}`).toBe('roll')
      } else {
        expect(result, `class ${cls}`).toEqual({
          kind: 'rejected',
          message: SELF_BUFF_CLASS_REJECT[skill],
        })
      }
    }
  })

  it('활보법을 검사(4)가 쓰면 클래스 거부다', () => {
    expect(judge('haste', { class: FIGHTER })).toEqual({
      kind: 'rejected',
      message: '포졸만 사용할 수 있는 기술입니다.',
    })
  })

  it.each(SELF_BUFF_SKILLS)('%s는 무적(9)·초인(10)·12가 클래스와 무관하게 통과한다', (skill) => {
    for (const cls of [INVINCIBLE, CARETAKER, DM]) {
      expect(judge(skill, { class: cls }).kind, `class ${cls}`).toBe('roll')
    }
  })
})

describe('judgeSelfBuff — 판정 순서(클래스 → 사용 중 → 무기 → 대기)', () => {
  it('클래스 거부가 사용 중보다 먼저다', () => {
    const result = judge('haste', {
      class: FIGHTER,
      selfBuffs: { haste: { until: NOW + 10, readyAt: NOW + 100 } },
    })

    expect(result).toEqual({ kind: 'rejected', message: SELF_BUFF_CLASS_REJECT.haste })
  })

  it('사용 중이 무기보다 먼저다(살기충전)', () => {
    const result = judge(
      'accurate',
      { selfBuffs: { accurate: { until: NOW, readyAt: NOW + 100 } } },
      { hasWeapon: false },
    )

    expect(result).toEqual({ kind: 'rejected', message: SELF_BUFF_IN_USE_REJECT.accurate })
  })

  it('무기가 대기보다 먼저다(살기충전)', () => {
    const result = judge(
      'accurate',
      { selfBuffs: { accurate: { until: null, readyAt: NOW + 100 } } },
      { hasWeapon: false },
    )

    expect(result).toEqual({ kind: 'rejected', message: SELF_BUFF_NO_WEAPON_REJECT })
  })

  it('사용 중이 대기보다 먼저다', () => {
    const result = judge('pray', { selfBuffs: { pray: { until: NOW + 1, readyAt: NOW + 600 } } })

    expect(result).toEqual({ kind: 'rejected', message: SELF_BUFF_IN_USE_REJECT.pray })
  })

  it('정리 전 만료값(until < now)은 사용 중이 아니다 — 대기로 넘어간다', () => {
    const result = judge('haste', { selfBuffs: { haste: { until: NOW - 1, readyAt: NOW + 30 } } })

    expect(result).toEqual({ kind: 'rejected', message: upDmgWaitMessage(30) })
  })

  it('다른 기술의 사용 중·대기는 보지 않는다', () => {
    const result = judge('haste', {
      selfBuffs: { power: { until: NOW + 10, readyAt: NOW + 600 } },
    })

    expect(result.kind).toBe('roll')
  })
})

describe('judgeSelfBuff — 무기(살기충전만)', () => {
  it('살기충전은 무기가 없으면 거부다', () => {
    expect(judge('accurate', {}, { hasWeapon: false })).toEqual({
      kind: 'rejected',
      message: '장비하고 있는 무기가 없습니다!',
    })
  })

  it.each(['haste', 'pray', 'power', 'meditate'] as const)('%s는 무기 없이 통과한다', (skill) => {
    expect(judge(skill, {}, { hasWeapon: false }).kind).toBe('roll')
  })
})

describe('judgeSelfBuff — 대기(D8, upDmgWaitMessage 재사용)', () => {
  it('600초 남으면 10분 00초 기다리세요.', () => {
    const result = judge('haste', { selfBuffs: { haste: { until: null, readyAt: NOW + 600 } } })

    expect(result).toEqual({ kind: 'rejected', message: '10분 00초 기다리세요.' })
  })

  it('110초 남으면 1분 50초 기다리세요.', () => {
    const result = judge('meditate', {
      selfBuffs: { meditate: { until: null, readyAt: NOW + 110 } },
    })

    expect(result).toEqual({ kind: 'rejected', message: '1분 50초 기다리세요.' })
  })

  it('now == readyAt이면 통과한다', () => {
    const result = judge('power', { selfBuffs: { power: { until: null, readyAt: NOW } } })

    expect(result.kind).toBe('roll')
  })
})

describe('judgeSelfBuff — 성공률(D7, 유효 능력치)', () => {
  it.each(SELF_BUFF_SKILLS)(
    '%s의 성공률은 upDmgChance(level, bonusOf(유효 chanceStat))다',
    (skill) => {
      const character = makeCharacter({ class: ALLOWED[skill], stats: [10, 20, 10, 10, 26] })
      const stat = effectiveStatsAt(character, NOW)[StatIndex[SELF_BUFF_RULES[skill].chanceStat]]

      const result = judgeSelfBuff({ skill, character, hasWeapon: true, now: NOW })

      expect(result).toEqual({
        kind: 'roll',
        chance: upDmgChance({ level: LEVEL, dexBonus: bonusOf(stat) }),
      })
    },
  )

  it('L5·민첩 17이면 42다', () => {
    expect(judge('power')).toEqual({ kind: 'roll', chance: 42 })
  })

  it.each(['power', 'accurate'] as const)(
    '활보법 활성 중 %s의 성공률이 유효 민첩(17+15=32 → bonus 5)으로 오른다',
    (skill) => {
      const result = judge(skill, { selfBuffs: { haste: { until: NOW + 60, readyAt: NOW + 600 } } })

      expect(result).toEqual({ kind: 'roll', chance: 45 })
    },
  )

  it.each(['pray', 'meditate'] as const)('%s는 유효 신앙심을 쓴다', (skill) => {
    // 신앙심 30 → bonus 5, 민첩 0 → bonus -4. 신앙심을 쓰면 45.
    const base = judge(skill, { stats: [10, 0, 10, 10, 30] })
    expect(base).toEqual({ kind: 'roll', chance: 45 })
  })

  it('참선은 신원법 활성 중 유효 신앙심(17+5=22 → bonus 3)으로 오른다', () => {
    const result = judge('meditate', {
      selfBuffs: { pray: { until: NOW + 60, readyAt: NOW + 600 } },
    })

    expect(result).toEqual({ kind: 'roll', chance: 43 })
  })

  it('성공률 상한은 85다', () => {
    expect(judge('haste', { level: 40 })).toEqual({ kind: 'roll', chance: 85 })
  })
})
