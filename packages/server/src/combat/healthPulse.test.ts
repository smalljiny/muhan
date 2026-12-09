import { describe, it, expect } from 'vitest'
import { resolveHpMax, resolveMpMax, type Character } from 'shared'
import { resolveHealthPulse } from './healthPulse.js'
import { resolvePlayerDot } from './dot.js'
import {
  NOW,
  ACTIVE_DISEASE,
  ACTIVE_POISON,
  ctxOf,
  fixedRng,
  makeChar,
  roomWith,
} from './dotFixtures.testutil.js'
import { regenVitals } from '../progression/regen.js'
import { RHEALR, RPHARM, RPPOIS, RPBEFU } from '../world/roomFlags.js'

/**
 * healthPulse.ts — player.c:578~736 `LT_HEALS` pulse의 분기 디스패치(A/B/C)와 다음 interval 테스트.
 *
 * 분기별 산술은 `regenVitals`(A)·`resolvePlayerDot`(B·C)가 소유하므로 여기서는 디스패치 대상과
 * 오라클 interval(A 5·RHEALR trunc(5/3), B 30-3*bonus[con], C 5-3*bonus[piety])을 검증한다.
 * 기준 캐릭터는 con 16·piety 14(둘 다 bonus 1)라 기본 interval은 B 27, C 2다.
 */

/** con·piety만 바꾼 stats. */
function statsWith(con: number, piety: number): Character['stats'] {
  return [16, 18, con, 10, piety]
}

/** 두 resolver에 같은 굴림을 주도록 호출마다 새 컨텍스트를 만든다. */
const ctx = (roll = 3) => ctxOf(fixedRng(roll))

describe('resolveHealthPulse — 분기 A(비-harm·비-ill)', () => {
  it.each([
    { label: '일반 상태', overrides: { hpCurrent: 30, mpCurrent: 10 } },
    {
      label: '만료된 독(until<now)',
      overrides: { statusEffects: { poison: { until: NOW - 1, interval: 30 } } },
    },
  ])('$label: regenVitals 결과·interval 5·died=false·쿨다운 없음', ({ overrides }) => {
    const char = makeChar(overrides)
    const room = roomWith()

    expect(resolveHealthPulse(char, room, ctx())).toEqual({
      character: regenVitals(char, room, NOW),
      died: false,
      intervalSec: 5,
      attackCooldownSec: null,
    })
  })

  it('사망 취소 상태(hp 0) 입력도 분기 A로 재생돼 hp≥1이 된다', () => {
    const char = makeChar({ hpCurrent: 0 })
    const room = roomWith()
    const result = resolveHealthPulse(char, room, ctx())

    expect(result.character).toEqual(regenVitals(char, room, NOW))
    expect(result.character.hpCurrent).toBeGreaterThanOrEqual(1)
  })

  it('RHEALR 방: interval trunc(5/3)=1, hp·mp가 +100 가산 뒤 최대치로 클램프된다', () => {
    const char = makeChar({ hpCurrent: 10, mpCurrent: 5 })
    const result = resolveHealthPulse(char, roomWith(RHEALR), ctx())

    expect(result.intervalSec).toBe(1)
    expect(result.character.hpCurrent).toBe(resolveHpMax(char))
    expect(result.character.mpCurrent).toBe(resolveMpMax(char))
  })
})

describe('resolveHealthPulse — 잠력격발 유효 최대치(#249)', () => {
  it('분기 A 재생은 ctx.now 기준 활성 잠력격발이면 기본 최대치 +100까지 클램프한다', () => {
    const base = makeChar()
    const active = makeChar({
      hpCurrent: resolveHpMax(base),
      mpCurrent: resolveMpMax(base),
      upDmg: { until: NOW, readyAt: NOW + 1080 },
    })
    const result = resolveHealthPulse(active, roomWith(RHEALR), ctx())

    expect(result.character.hpCurrent).toBe(resolveHpMax(base) + 100)
    expect(result.character.mpCurrent).toBe(resolveMpMax(base) + 100)
  })
})

describe('resolveHealthPulse — 분기 B(비-harm·ill)', () => {
  it.each([
    { label: '독', bits: [], overrides: { statusEffects: ACTIVE_POISON }, died: false },
    {
      label: '질병(RHEALR 방이어도 B)',
      bits: [RHEALR],
      overrides: { statusEffects: ACTIVE_DISEASE },
      died: false,
    },
    {
      label: '치명 독',
      bits: [],
      overrides: { hpCurrent: 1, statusEffects: ACTIVE_POISON },
      died: true,
    },
  ])(
    '$label: resolvePlayerDot 반환(died=$died)에 interval 30-3*bonus[con]=27을 더한다',
    ({ bits, overrides, died }) => {
      const char = makeChar(overrides)
      const room = roomWith(...bits)
      const result = resolveHealthPulse(char, room, ctx(10))

      expect(result).toEqual({ ...resolvePlayerDot(char, room, ctx(10)), intervalSec: 27 })
      expect(result.died).toBe(died)
    },
  )

  it.each([
    { con: 3, bonus: -3, interval: 39 },
    { con: 10, bonus: 0, interval: 30 },
    { con: 44, bonus: 7, interval: 9 },
  ])('con $con(bonus $bonus) → interval 30-3*bonus = $interval', ({ con, interval }) => {
    const char = makeChar({ stats: statsWith(con, 14), statusEffects: ACTIVE_POISON })

    expect(resolveHealthPulse(char, roomWith(), ctx(1)).intervalSec).toBe(interval)
  })
})

describe('resolveHealthPulse — 분기 C(harm)', () => {
  it.each([
    { label: 'RPPOIS·RPBEFU 위험방', bits: [RPHARM, RPPOIS, RPBEFU], overrides: {} },
    { label: 'harm이 ill보다 우선', bits: [RPHARM], overrides: { statusEffects: ACTIVE_DISEASE } },
    { label: 'harm이 RHEALR보다 우선', bits: [RPHARM, RHEALR], overrides: {} },
  ])(
    '$label: resolvePlayerDot 반환에 interval 5-3*bonus[piety]=2를 더한다',
    ({ bits, overrides }) => {
      const char = makeChar(overrides)
      const room = roomWith(...bits)

      expect(resolveHealthPulse(char, room, ctx(5))).toEqual({
        ...resolvePlayerDot(char, room, ctx(5)),
        intervalSec: 2,
      })
    },
  )

  it.each([
    { piety: 3, bonus: -3, interval: 14 },
    { piety: 10, bonus: 0, interval: 5 },
    { piety: 18, bonus: 2, interval: -1 },
    { piety: 44, bonus: 7, interval: -16 },
  ])(
    'piety $piety(bonus $bonus) → interval 5-3*bonus = $interval (0 이하 클램프 없음)',
    ({ piety, interval }) => {
      const char = makeChar({ stats: statsWith(16, piety) })

      expect(resolveHealthPulse(char, roomWith(RPHARM), ctx()).intervalSec).toBe(interval)
    },
  )
})

describe('resolveHealthPulse — immutability', () => {
  it.each([
    { label: 'A', bits: [RHEALR], overrides: {} },
    { label: 'B', bits: [], overrides: { statusEffects: ACTIVE_DISEASE } },
    { label: 'C', bits: [RPHARM, RPPOIS], overrides: {} },
  ])('분기 $label: 입력 Character를 변형하지 않는다', ({ bits, overrides }) => {
    const char = makeChar(overrides)
    const snapshot = structuredClone(char)

    resolveHealthPulse(char, roomWith(...bits), ctx())

    expect(char).toEqual(snapshot)
  })
})
