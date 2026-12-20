import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import type { Character } from '../schema/character.js'
import { approve } from '../oracle/runner.js'
import { goldenFixtureSchema, type GoldenFixture } from '../oracle/types.js'
import {
  SELF_BUFF_SKILLS,
  SELF_BUFF_RULES,
  SELF_BUFF_EXPIRY_ORDER,
  isSelfBuffActive,
  activeSelfBuffs,
  selfBuffDuration,
  selfBuffStatModifiers,
  effectiveStatsAt,
  selfBuffEffectOff,
  type SelfBuffSkill,
} from './selfBuffs.js'
import {
  isSelfBuffActive as isSelfBuffActiveFromBarrel,
  effectiveStatsAt as effectiveStatsAtFromBarrel,
  SELF_BUFF_RULES as SELF_BUFF_RULES_FROM_BARREL,
} from '../index.js'

/** 효과 만료 틱 — 활성 경계 판정의 기준점. */
const UNTIL = 1_000

/** `until`을 둔 selfBuffs 엔트리 하나(`readyAt`은 고정값). */
function entry(until: number | null): { until: number | null; readyAt: number } {
  return { until, readyAt: 5_000 }
}

/** 능력치 base [힘, 민첩, 체력, 지식, 신앙심]. */
const BASE_STATS: Character['stats'] = [10, 12, 14, 8, 16]

describe('SELF_BUFF_SKILLS·SELF_BUFF_RULES (command9.c haste·pray·power·accurate·meditate)', () => {
  it('다섯 기술 키를 고정한다', () => {
    expect(SELF_BUFF_SKILLS).toEqual(['haste', 'pray', 'power', 'accurate', 'meditate'])
  })

  it('허용 클래스(mtype.h 클래스 인덱스)를 고정한다', () => {
    expect(SELF_BUFF_RULES.haste.classes).toEqual([7])
    expect(SELF_BUFF_RULES.pray.classes).toEqual([3, 6])
    expect(SELF_BUFF_RULES.power.classes).toEqual([4])
    expect(SELF_BUFF_RULES.accurate.classes).toEqual([1, 8])
    expect(SELF_BUFF_RULES.meditate.classes).toEqual([6, 3])
  })

  it('성공률 능력치를 고정한다(활보법·기공집결·살기충전 민첩, 신원법·참선 신앙심)', () => {
    expect(SELF_BUFF_RULES.haste.chanceStat).toBe('dexterity')
    expect(SELF_BUFF_RULES.power.chanceStat).toBe('dexterity')
    expect(SELF_BUFF_RULES.accurate.chanceStat).toBe('dexterity')
    expect(SELF_BUFF_RULES.pray.chanceStat).toBe('piety')
    expect(SELF_BUFF_RULES.meditate.chanceStat).toBe('piety')
  })

  it('효과를 고정한다(민첩 +15, 신앙심 +5, 힘 +3, THAC0 −3, 지식 +3)', () => {
    expect(SELF_BUFF_RULES.haste.statDelta).toEqual({ stat: 'dexterity', delta: 15 })
    expect(SELF_BUFF_RULES.pray.statDelta).toEqual({ stat: 'piety', delta: 5 })
    expect(SELF_BUFF_RULES.power.statDelta).toEqual({ stat: 'strength', delta: 3 })
    expect(SELF_BUFF_RULES.accurate.statDelta).toBeUndefined()
    expect(SELF_BUFF_RULES.accurate.thacoDelta).toBe(-3)
    expect(SELF_BUFF_RULES.meditate.statDelta).toEqual({ stat: 'intelligence', delta: 3 })
    for (const skill of ['haste', 'pray', 'power', 'meditate'] as const)
      expect(SELF_BUFF_RULES[skill].thacoDelta).toBeUndefined()
  })

  it('쿨다운을 고정한다(600·600·600·700·700)', () => {
    expect(SELF_BUFF_SKILLS.map((s) => SELF_BUFF_RULES[s].cooldownSec)).toEqual([
      600, 600, 600, 700, 700,
    ])
  })

  it('실패 대기를 고정한다(10·10·10·110·110 = 쿨다운 − 590, D8)', () => {
    expect(SELF_BUFF_SKILLS.map((s) => SELF_BUFF_RULES[s].failWaitSec)).toEqual([
      10, 10, 10, 110, 110,
    ])
    for (const skill of SELF_BUFF_SKILLS)
      expect(SELF_BUFF_RULES[skill].failWaitSec).toBe(SELF_BUFF_RULES[skill].cooldownSec - 590)
  })

  it('shared 배럴에서 같은 표를 export한다', () => {
    expect(SELF_BUFF_RULES_FROM_BARREL).toBe(SELF_BUFF_RULES)
  })
})

describe('SELF_BUFF_EXPIRY_ORDER', () => {
  it('원본 update_ply 순서에서 잠력격발을 뺀 순서다', () => {
    expect(SELF_BUFF_EXPIRY_ORDER).toEqual(['haste', 'power', 'accurate', 'meditate', 'pray'])
  })
})

describe('selfBuffDuration', () => {
  it('레벨 16 → circle 4 → 가산 0(120·150)', () => {
    expect(selfBuffDuration('haste', 16)).toBe(120)
    expect(selfBuffDuration('power', 16)).toBe(120)
    expect(selfBuffDuration('accurate', 16)).toBe(150)
    expect(selfBuffDuration('meditate', 16)).toBe(150)
  })

  it('레벨 17 → circle 5 → +60(180·210)', () => {
    expect(selfBuffDuration('haste', 17)).toBe(180)
    expect(selfBuffDuration('power', 17)).toBe(180)
    expect(selfBuffDuration('accurate', 17)).toBe(210)
    expect(selfBuffDuration('meditate', 17)).toBe(210)
  })

  it('레벨 37 → circle 10 → +120(240·270)', () => {
    expect(selfBuffDuration('haste', 37)).toBe(240)
    expect(selfBuffDuration('power', 37)).toBe(240)
    expect(selfBuffDuration('accurate', 37)).toBe(270)
    expect(selfBuffDuration('meditate', 37)).toBe(270)
  })

  it('신원법은 레벨과 무관하게 300이다', () => {
    for (const level of [1, 16, 17, 37, 127]) expect(selfBuffDuration('pray', level)).toBe(300)
  })
})

describe('isSelfBuffActive', () => {
  it('now == until이면 활성이다', () => {
    expect(isSelfBuffActive({ selfBuffs: { haste: entry(UNTIL) } }, 'haste', UNTIL)).toBe(true)
  })

  it('now == until + 1이면 비활성이다(정리 전 만료값)', () => {
    expect(isSelfBuffActive({ selfBuffs: { haste: entry(UNTIL) } }, 'haste', UNTIL + 1)).toBe(false)
  })

  it('until: null이면 비활성이다', () => {
    expect(isSelfBuffActive({ selfBuffs: { haste: entry(null) } }, 'haste', UNTIL)).toBe(false)
  })

  it('엔트리 부재·selfBuffs 부재는 비활성이다', () => {
    expect(isSelfBuffActive({ selfBuffs: {} }, 'haste', UNTIL)).toBe(false)
    expect(isSelfBuffActive({}, 'haste', UNTIL)).toBe(false)
  })

  it('다른 기술 엔트리는 영향이 없다', () => {
    const character = { selfBuffs: { pray: entry(UNTIL), meditate: entry(UNTIL) } }
    expect(isSelfBuffActive(character, 'haste', UNTIL)).toBe(false)
    expect(isSelfBuffActive(character, 'pray', UNTIL)).toBe(true)
  })

  it('shared 배럴에서 같은 함수를 export한다', () => {
    expect(isSelfBuffActiveFromBarrel).toBe(isSelfBuffActive)
  })
})

describe('activeSelfBuffs', () => {
  it('SELF_BUFF_EXPIRY_ORDER 순서로 활성 기술만 돌려준다', () => {
    const character = {
      selfBuffs: {
        pray: entry(UNTIL),
        haste: entry(UNTIL),
        meditate: entry(UNTIL - 1), // 정리 전 만료값
        accurate: entry(null),
        power: entry(UNTIL + 50),
      },
    }
    expect(activeSelfBuffs(character, UNTIL)).toEqual(['haste', 'power', 'pray'])
  })

  it('selfBuffs가 없으면 빈 배열이다', () => {
    expect(activeSelfBuffs({}, UNTIL)).toEqual([])
  })
})

describe('selfBuffStatModifiers', () => {
  it('능력치 가산이 있는 기술마다 source selfBuff:<skill> 모디파이어를 만든다', () => {
    expect(selfBuffStatModifiers(['haste', 'accurate', 'meditate'])).toEqual([
      { source: 'selfBuff:haste', stat: 'dexterity', delta: 15 },
      { source: 'selfBuff:meditate', stat: 'intelligence', delta: 3 },
    ])
  })

  it('빈 입력이면 빈 배열이다', () => {
    expect(selfBuffStatModifiers([])).toEqual([])
  })
})

describe('effectiveStatsAt', () => {
  it('활성 없음 → base와 같은 값의 새 배열(참조 다름)', () => {
    const character = { stats: BASE_STATS, selfBuffs: { haste: entry(UNTIL - 1) } }
    const result = effectiveStatsAt(character, UNTIL)
    expect(result).toEqual(BASE_STATS)
    expect(result).not.toBe(BASE_STATS)
  })

  it('selfBuffs 부재 → base와 같은 값의 새 배열', () => {
    const result = effectiveStatsAt({ stats: BASE_STATS }, UNTIL)
    expect(result).toEqual(BASE_STATS)
    expect(result).not.toBe(BASE_STATS)
  })

  it('활보법+기공집결+참선+신원법 동시 활성 → [s0+3, s1+15, s2, s3+3, s4+5]', () => {
    const character = {
      stats: BASE_STATS,
      selfBuffs: {
        haste: entry(UNTIL),
        power: entry(UNTIL),
        meditate: entry(UNTIL),
        pray: entry(UNTIL),
      },
    }
    const [s0, s1, s2, s3, s4] = BASE_STATS
    expect(effectiveStatsAt(character, UNTIL)).toEqual([s0 + 3, s1 + 15, s2, s3 + 3, s4 + 5])
  })

  it('살기충전만 활성 → base와 같은 값(능력치 가산 없음)', () => {
    const character = { stats: BASE_STATS, selfBuffs: { accurate: entry(UNTIL) } }
    expect(effectiveStatsAt(character, UNTIL)).toEqual(BASE_STATS)
  })

  it('입력 문서를 변이하지 않는다(Object.freeze 입력)', () => {
    const stats = Object.freeze([...BASE_STATS]) as unknown as Character['stats']
    const haste = Object.freeze(entry(UNTIL))
    const selfBuffs = Object.freeze({ haste })
    const character = Object.freeze({ stats, selfBuffs })
    expect(() => effectiveStatsAt(character, UNTIL)).not.toThrow()
    expect(character.stats).toEqual(BASE_STATS)
    expect(character.selfBuffs).toEqual({ haste: entry(UNTIL) })
  })

  it('shared 배럴에서 같은 함수를 export한다', () => {
    expect(effectiveStatsAtFromBarrel).toBe(effectiveStatsAt)
  })
})

describe('selfBuffEffectOff', () => {
  it('until만 null로 두고 readyAt을 유지한 새 객체를 돌려준다(입력 불변)', () => {
    const input = Object.freeze({ until: 5, readyAt: 9 })
    const off = selfBuffEffectOff(input)
    expect(off).toEqual({ until: null, readyAt: 9 })
    expect(off).not.toBe(input)
    expect(input).toEqual({ until: 5, readyAt: 9 })
  })
})

// 체크인된 골든 fixture(독립 옮겨 적기)를 selfBuffDuration SUT로 교차검증한다. negative control이
// 없으면 approval이 vacuous하므로 함께 둔다(carry·priceConfig 선례).
interface SelfBuffDurationInput {
  readonly skill: SelfBuffSkill
  readonly level: number
}

function loadSelfBuffDurationFixture(): GoldenFixture<SelfBuffDurationInput, number> {
  const url = new URL('../oracle/fixtures/self_buff_duration.json', import.meta.url)
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
  return goldenFixtureSchema.parse(parsed) as GoldenFixture<SelfBuffDurationInput, number>
}

describe('self_buff_duration 골든 fixture approve', () => {
  it('approve(self_buff_duration, selfBuffDuration)가 전 케이스를 throw 없이 통과한다', () => {
    expect(() =>
      approve(loadSelfBuffDurationFixture(), (input) => selfBuffDuration(input.skill, input.level)),
    ).not.toThrow()
  })

  it('selfBuffDuration + 1 가짜 SUT에는 approve가 throw한다(negative control)', () => {
    expect(() =>
      approve(
        loadSelfBuffDurationFixture(),
        (input) => selfBuffDuration(input.skill, input.level) + 1,
      ),
    ).toThrow()
  })
})
