import { describe, it, expect } from 'vitest'
import { spyRng } from './dice.testutil.js'
import {
  resolveTurnCooldownSkill,
  type TurnCooldownAttacker,
  type TurnCooldownSkill,
  type TurnCooldownTarget,
} from './turnCooldownSkill.js'

/**
 * 혈도봉쇄·독살포 굴림 순서·개수·결과 — 원본 대조 표(스펙 §1.1.1, D5·D6·D10).
 *
 * 스크립트 rng(`spyRng`)가 호출마다 `(min, max)`를 기록하고 정해진 값을 돌려준다. 기대값은 원문에서
 * 손으로 계산한 리터럴이다. 원본은 처치 갈래(command7.c:1281-1286·1388-1393)가 return하지 않고 지속
 * 굴림(:1291·:1398)에 도달하므로 성공 갈래는 늘 굴림 4개를 소비한다(Story 1 보고서 T1.1).
 */

const ASSASSIN = 1
const RANGER = 7
const INVINCIBLE = 9

const SUCCESS_ROLLS = [
  [1, 100],
  [25, 100],
  [1, 6],
  [1, 6],
]
const POISON_SUCCESS_ROLLS = [
  [1, 100],
  [10, 100],
  [1, 6],
  [1, 6],
]

function run(
  skill: TurnCooldownSkill,
  values: readonly number[],
  a: Partial<TurnCooldownAttacker> = {},
  t: Partial<TurnCooldownTarget> = {},
) {
  const { rng, calls } = spyRng(values)
  const attacker: TurnCooldownAttacker = {
    // c(9) = 3, bonus[17] = 2 → 대상 레벨 1에서 chance 40 + 12 = 52
    level: 9,
    class: INVINCIBLE,
    dexterity: 17,
    piety: 10,
    effectiveIntelligence: 10,
    ...a,
  }
  const target: TurnCooldownTarget = { level: 1, hpCurrent: 100, hpMax: 100, undead: false, ...t }
  const result = resolveTurnCooldownSkill(rng, { skill, attacker, target })
  return { result, calls }
}

describe('혈도봉쇄 magic_stop — 굴림 순서', () => {
  // command7.c:1258 — 1d100 > chance(52)면 실패, 굴림 1개
  it('실패는 굴림 1개 (1,100)·resisted', () => {
    const { result, calls } = run('magic_stop', [53])
    expect(result).toEqual({ outcome: 'resisted' })
    expect(calls).toEqual([[1, 100]])
  })

  // command7.c:1273 — 성공·급소 실패: mrand(25,100) > chance, 지속 굴림 2개(:1291)
  it('성공·급소 실패는 굴림 4개·applied', () => {
    const { result, calls } = run('magic_stop', [52, 53, 3, 4])
    expect(result).toEqual({ outcome: 'applied' })
    expect(calls).toEqual(SUCCESS_ROLLS)
  })

  // command7.c:1274 — 급소: dmg = hpcur/2, 원장 min(hp, dmg)
  it('성공·급소는 damaged·trunc(hp/2)', () => {
    const { result, calls } = run('magic_stop', [1, 52, 1, 1])
    expect(result).toEqual({ outcome: 'damaged', damage: { amount: 50, ledger: 50 } })
    expect(calls).toEqual(SUCCESS_ROLLS)
  })

  // command7.c:1274 — 홀수 hp 7 → 3
  it('hp 7 급소 → 3', () => {
    const { result } = run('magic_stop', [1, 25, 1, 1], {}, { hpCurrent: 7 })
    expect(result.damage).toEqual({ amount: 3, ledger: 3 })
  })

  // command7.c:1274 — hp 1 → 0(처치 불가)
  it('hp 1 급소 → amount 0', () => {
    const { result } = run('magic_stop', [1, 25, 1, 1], {}, { hpCurrent: 1 })
    expect(result).toEqual({ outcome: 'damaged', damage: { amount: 0, ledger: 0 } })
  })

  // command7.c:1279 — hp 2 → 1 < 2, 처치 줄(:1281)에 도달하지 않는다
  it('hp 2 급소 → amount 1(처치 불가)', () => {
    const { result } = run('magic_stop', [1, 25, 1, 1], {}, { hpCurrent: 2 })
    expect(result.damage).toEqual({ amount: 1, ledger: 1 })
  })

  // command7.c:1273 — 급소 경계 chance 24/25: chance 24면 mrand(25,100) 최소값 25로도 급소가 나지 않는다
  it('급소 경계 chance 24 — 굴림 25 → applied', () => {
    // c(5) - c(5) = 0, bonus[24] = 4 → 24
    const { result, calls } = run(
      'magic_stop',
      [1, 25, 1, 1],
      { level: 5, dexterity: 24 },
      { level: 5 },
    )
    expect(result).toEqual({ outcome: 'applied' })
    expect(calls).toEqual(SUCCESS_ROLLS)
  })

  // command7.c:1273 — chance 26: 굴림 25·26 → 급소(<=), 27 → 없음
  it.each([
    { roll: 25, outcome: 'damaged' },
    { roll: 26, outcome: 'damaged' },
    { roll: 27, outcome: 'applied' },
  ])('급소 경계 chance 26 — 굴림 $roll → $outcome', ({ roll, outcome }) => {
    // c(9) - c(5) = 1 → 20, bonus[14] = 1 → 6
    const { result } = run('magic_stop', [1, roll, 1, 1], { dexterity: 14 }, { level: 5 })
    expect(result.outcome).toBe(outcome)
  })

  // command7.c:1257 — 포졸 +10은 1d100과 급소 판정 모두에 쓰인다(chance 62)
  it('포졸 chance 62 — 1d100 62·급소 62 → damaged', () => {
    const { result } = run('magic_stop', [62, 62, 1, 1], { class: RANGER })
    expect(result.outcome).toBe('damaged')
  })

  // command7.c:1258 — 포졸 chance 62에서 63은 실패
  it('포졸 chance 62 — 1d100 63 → resisted', () => {
    const { result, calls } = run('magic_stop', [63], { class: RANGER })
    expect(result).toEqual({ outcome: 'resisted' })
    expect(calls).toEqual([[1, 100]])
  })
})

describe('독살포 poison_mon — 굴림 순서', () => {
  // command7.c:1364
  it('실패는 굴림 1개 (1,100)·resisted', () => {
    const { result, calls } = run('poison_mon', [53], { class: ASSASSIN })
    expect(result).toEqual({ outcome: 'resisted' })
    expect(calls).toEqual([[1, 100]])
  })

  // command7.c:1379·1380 — 성공이면 MPOISN, 피해 굴림 mrand(10,100) > chance면 피해 없음
  it('성공·피해 없음은 굴림 4개·applied·poison', () => {
    const { result, calls } = run('poison_mon', [1, 53, 1, 1], { class: ASSASSIN })
    expect(result).toEqual({ outcome: 'applied', poison: true })
    expect(calls).toEqual(POISON_SUCCESS_ROLLS)
  })

  // command7.c:1381 — dmg = hpmax/3
  it('성공·피해는 damaged·trunc(hpmax/3)', () => {
    const { result, calls } = run('poison_mon', [1, 52, 1, 1], { class: ASSASSIN })
    expect(result).toEqual({ outcome: 'damaged', poison: true, damage: { amount: 33, ledger: 33 } })
    expect(calls).toEqual(POISON_SUCCESS_ROLLS)
  })

  // command7.c:1381 — hpmax 2 → 0
  it('hpmax 2 → amount 0', () => {
    const { result } = run(
      'poison_mon',
      [1, 10, 1, 1],
      { class: ASSASSIN },
      { hpCurrent: 2, hpMax: 2 },
    )
    expect(result).toEqual({ outcome: 'damaged', poison: true, damage: { amount: 0, ledger: 0 } })
  })

  // command7.c:1386 — D6 정정: 원본은 차감 뒤 MIN(hpcur, dmg) = MIN(20-30, 30) = -10, 포트는 차감 전 MIN(20, 30) = 20
  it('D6 정정 — 원장은 차감 전 min(hp, amount)', () => {
    const { result } = run(
      'poison_mon',
      [1, 10, 1, 1],
      { class: ASSASSIN },
      { hpCurrent: 20, hpMax: 90 },
    )
    expect(result.damage).toEqual({ amount: 30, ledger: 20 })
  })

  // command7.c:1388·1398 — amount >= hp(처치 가능)여도 처치 갈래가 return하지 않아 지속 굴림 2개를 소비한다
  it('처치 가능한 피해도 굴림 4개', () => {
    const { result, calls } = run(
      'poison_mon',
      [1, 10, 1, 1],
      { class: ASSASSIN },
      { hpCurrent: 10, hpMax: 90 },
    )
    expect(result.damage).toEqual({ amount: 30, ledger: 10 })
    expect(calls).toEqual(POISON_SUCCESS_ROLLS)
  })
})

describe('공통 — 대상 hp < 1(D10)과 지속 굴림 미보고(D5)', () => {
  it.each([
    // command7.c:1258
    { skill: 'magic_stop' as const, hp: 0 },
    // command7.c:1364
    { skill: 'poison_mon' as const, hp: 0 },
    // magic3.c:229
    { skill: 'turn' as const, hp: 0 },
    // magic3.c:350
    { skill: 'absorb' as const, hp: -3 },
  ])('$skill 대상 hp $hp → 굴림 0개·resisted', ({ skill, hp }) => {
    const { result, calls } = run(skill, [1, 1, 1, 1], {}, { hpCurrent: hp, undead: true })
    expect(result).toEqual({ outcome: 'resisted' })
    expect(calls).toEqual([])
  })

  // command7.c:1291·1398 — 지속 굴림 값은 결과에 싣지 않는다
  it.each(['magic_stop', 'poison_mon'] as const)('%s 결과에 dur 키가 없다', (skill) => {
    const { result } = run(skill, [1, 10, 6, 6])
    expect(Object.keys(result)).not.toContain('dur')
  })
})
