import { describe, it, expect } from 'vitest'
import { spyRng } from './dice.testutil.js'
import {
  resolveTurnCooldownSkill,
  type TurnCooldownAttacker,
  type TurnCooldownSkill,
  type TurnCooldownTarget,
} from './turnCooldownSkill.js'

/**
 * 방혼술·흡성대법 굴림 순서·개수·결과 — 원본 대조 표(스펙 §1.1.1, D6·D7).
 *
 * 스크립트 rng(`spyRng`)로 소비 개수·범위를 단언한다. 기대값은 원문에서 손으로 계산한 리터럴이다.
 */

const CLERIC = 3
const MAGE = 5

function run(
  skill: TurnCooldownSkill,
  values: readonly number[],
  a: Partial<TurnCooldownAttacker> = {},
  t: Partial<TurnCooldownTarget> = {},
) {
  const { rng, calls } = spyRng(values)
  const attacker: TurnCooldownAttacker = {
    level: 9,
    class: skill === 'turn' ? CLERIC : MAGE,
    dexterity: 10,
    // bonus[10] = 0 → 방혼술 chance 40 + 0 + 25 = 65, 소멸 임계 90
    piety: 10,
    // bonus[24] = 4 → 흡성대법 chance 40 + 20 = 60
    effectiveIntelligence: 24,
    ...a,
  }
  const target: TurnCooldownTarget = {
    level: 1,
    hpCurrent: 100,
    hpMax: 100,
    undead: skill === 'turn',
    ...t,
  }
  const result = resolveTurnCooldownSkill(rng, { skill, attacker, target })
  return { result, calls }
}

describe('방혼술 turn — 굴림 순서', () => {
  // magic3.c:229 — 1d100 > chance(65)면 실패, 굴림 1개
  it('실패는 굴림 1개 (1,100)·resisted', () => {
    const { result, calls } = run('turn', [66])
    expect(result).toEqual({ outcome: 'resisted' })
    expect(calls).toEqual([[1, 100]])
  })

  // magic3.c:239·251 — 성공 뒤 두 번째 1d100, 90 이하면 피해 max(1, hp/2)
  it('신앙심 보너스 0에서 90 → damaged', () => {
    const { result, calls } = run('turn', [65, 90])
    expect(result).toEqual({ outcome: 'damaged', damage: { amount: 50, ledger: 50 } })
    expect(calls).toEqual([
      [1, 100],
      [1, 100],
    ])
  })

  // magic3.c:239·246 — 91 > 90 → 소멸, 원장 = hpcur(D6: 피해도 hpcur)
  it('신앙심 보너스 0에서 91 → destroyed', () => {
    const { result, calls } = run('turn', [65, 91])
    expect(result).toEqual({ outcome: 'destroyed', damage: { amount: 100, ledger: 100 } })
    expect(calls).toEqual([
      [1, 100],
      [1, 100],
    ])
  })

  // magic3.c:239 — 신앙심 보너스 1(piety 14)이면 임계 89
  it.each([
    { roll: 89, outcome: 'damaged' },
    { roll: 90, outcome: 'destroyed' },
  ])('신앙심 보너스 1에서 $roll → $outcome', ({ roll, outcome }) => {
    const { result } = run('turn', [1, roll], { piety: 14 })
    expect(result.outcome).toBe(outcome)
  })

  // magic3.c:246 — 소멸 원장·피해 = hpcur
  it('소멸 hp 37 → amount·ledger 37', () => {
    const { result } = run('turn', [1, 100], {}, { hpCurrent: 37 })
    expect(result.damage).toEqual({ amount: 37, ledger: 37 })
  })

  // magic3.c:251 — hp 1 → max(1, 0) = 1(처치)
  it('hp 1 피해 → amount 1', () => {
    const { result } = run('turn', [1, 1], {}, { hpCurrent: 1 })
    expect(result).toEqual({ outcome: 'damaged', damage: { amount: 1, ledger: 1 } })
  })

  // magic3.c:251·252 — hp 7 → 3, 원장 min(7, 3)
  it('hp 7 피해 → amount 3', () => {
    const { result } = run('turn', [1, 1], {}, { hpCurrent: 7 })
    expect(result.damage).toEqual({ amount: 3, ledger: 3 })
  })
})

describe('흡성대법 absorb — 굴림 1개', () => {
  // magic3.c:350 — 실패
  it('실패는 굴림 1개 (1,100)·resisted', () => {
    const { result, calls } = run('absorb', [61])
    expect(result).toEqual({ outcome: 'resisted' })
    expect(calls).toEqual([[1, 100]])
  })

  // magic3.c:350 — 언데드도 실패면 반동 없이 resisted
  it('언데드 대상 실패 → resisted', () => {
    const { result } = run('absorb', [61], {}, { undead: true })
    expect(result).toEqual({ outcome: 'resisted' })
  })

  // magic3.c:367-370 — D7 반동: 대상 MUNDED면 본인 MP 0, 피해 없음
  it('D7 언데드 반동 → backlash·drainSelfMp·피해 없음', () => {
    const { result, calls } = run('absorb', [60], {}, { undead: true })
    expect(result).toEqual({ outcome: 'backlash', drainSelfMp: true })
    expect(result.damage).toBeUndefined()
    expect(calls).toEqual([[1, 100]])
  })

  // magic3.c:376 — dmg = ((ply->level+73)/4)*10, 행위자 레벨 9 → 20*10 = 200
  it('레벨 9 → 200·selfHpGain 200', () => {
    const { result, calls } = run('absorb', [1], {}, { hpCurrent: 1000, hpMax: 1000 })
    expect(result).toEqual({
      outcome: 'damaged',
      damage: { amount: 200, ledger: 200 },
      selfHpGain: 200,
    })
    expect(calls).toEqual([[1, 100]])
  })

  // magic3.c:376 — 행위자 레벨 1 → trunc(74/4)*10 = 180
  it('흡성대법 레벨 1 → 180', () => {
    const { result } = run('absorb', [1], { level: 1 }, { hpCurrent: 1000, hpMax: 1000 })
    expect(result.damage).toEqual({ amount: 180, ledger: 180 })
    expect(result.selfHpGain).toBe(180)
  })

  // magic3.c:376 — 대상 레벨은 피해 식에 들어가지 않는다
  it('대상 레벨이 달라도 피해는 행위자 레벨로 정해진다', () => {
    // c(1) - c(5) = -1 → -20, bonus[44] = 7 → 35: chance 15라 굴림 1은 성공
    const { result } = run(
      'absorb',
      [1],
      { level: 1, effectiveIntelligence: 44 },
      { level: 5, hpCurrent: 1000, hpMax: 1000 },
    )
    expect(result.damage?.amount).toBe(180)
  })

  // magic3.c:377·379 — 원장은 차감 전 min(hp, dmg), 회복은 max(1, dmg)
  it('hp 50 → ledger 50, selfHpGain 200', () => {
    const { result } = run('absorb', [1], {}, { hpCurrent: 50 })
    expect(result).toEqual({
      outcome: 'damaged',
      damage: { amount: 200, ledger: 50 },
      selfHpGain: 200,
    })
  })

  // magic3.c:380-382 — D7 회복 상한 없음: 상한 줄이 주석 처리돼 결과에 최대치 클램프 필드가 없다
  it('D7 회복 상한 없음 — 결과 키는 outcome·damage·selfHpGain뿐', () => {
    const { result } = run('absorb', [1])
    expect(Object.keys(result).sort()).toEqual(['damage', 'outcome', 'selfHpGain'])
  })
})
