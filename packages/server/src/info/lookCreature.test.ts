import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import {
  computeConsider,
  computeMonsterWound,
  computePlayerWound,
  isMirrorName,
  monsterGlow,
  playerGlow,
} from './lookCreature.js'

describe('computeMonsterWound — 몬스터·자신 부상(command2.c:201-215)', () => {
  // hpmax 100 → 문턱 90·80·60·40·20. 문턱과 같은 값은 어느 갈래에도 들지 않는다.
  it.each([
    { hp: 100, wound: null },
    { hp: 90, wound: null },
    { hp: 89, wound: 'light' },
    { hp: 81, wound: 'light' },
    { hp: 80, wound: null },
    { hp: 79, wound: 'several' },
    { hp: 61, wound: 'several' },
    { hp: 60, wound: null },
    { hp: 59, wound: 'many' },
    { hp: 41, wound: 'many' },
    { hp: 40, wound: null },
    { hp: 39, wound: 'serious' },
    { hp: 21, wound: 'serious' },
    { hp: 20, wound: null },
    { hp: 19, wound: 'dying' },
    { hp: 0, wound: 'dying' },
    { hp: -5, wound: 'dying' },
  ])('hpmax 100, hp $hp → $wound', ({ hp, wound }) => {
    expect(computeMonsterWound(hp, 100)).toBe(wound)
  })

  // hpmax 7 → C 정수 나눗셈 절사: trunc(63/10)=6, trunc(56/10)=5, trunc(42/10)=4,
  // trunc(28/10)=2, trunc(14/10)=1. light(5<hp<6)·several(4<hp<5)·serious(1<hp<2)는 빈 구간이다.
  it.each([
    { hp: 7, wound: null },
    { hp: 6, wound: null },
    { hp: 5, wound: null },
    { hp: 4, wound: null },
    { hp: 3, wound: 'many' },
    { hp: 2, wound: null },
    { hp: 1, wound: null },
    { hp: 0, wound: 'dying' },
  ])('hpmax 7, hp $hp → $wound', ({ hp, wound }) => {
    expect(computeMonsterWound(hp, 7)).toBe(wound)
  })

  it('hpmax 7의 문턱은 절사값(trunc(7*9/10)=6, trunc(7*8/10)=5)이다', () => {
    expect(Math.trunc((7 * 9) / 10)).toBe(6)
    expect(Math.trunc((7 * 8) / 10)).toBe(5)
    // 실수 나눗셈(6.3·5.6)이면 hp 6이 light가 되지만, 절사하면 6 < 6이 거짓이라 null이다.
    expect(computeMonsterWound(6, 7)).toBeNull()
  })
})

describe('computePlayerWound — 사람 부상(command2.c:262)', () => {
  it.each([
    { hp: 30, hpmax: 100, wound: null },
    { hp: 29, hpmax: 100, wound: 'light' },
    { hp: 0, hpmax: 100, wound: 'light' },
    { hp: 100, hpmax: 100, wound: null },
    // hpmax 7 → trunc(21/10) = 2.
    { hp: 2, hpmax: 7, wound: null },
    { hp: 1, hpmax: 7, wound: 'light' },
  ])('hp $hp / $hpmax → $wound', ({ hp, hpmax, wound }) => {
    expect(computePlayerWound(hp, hpmax)).toBe(wound)
  })
})

describe('computeConsider — consider(creature.c:676-678)', () => {
  it.each([
    { observer: 10, target: 10, diff: 0 },
    { observer: 8, target: 11, diff: 0 },
    { observer: 12, target: 8, diff: 1 },
    { observer: 8, target: 12, diff: -1 },
    { observer: 16, target: 8, diff: 2 },
    { observer: 8, target: 16, diff: -2 },
    { observer: 20, target: 8, diff: 3 },
    { observer: 8, target: 20, diff: -3 },
    { observer: 24, target: 8, diff: 4 },
    { observer: 8, target: 24, diff: -4 },
    // 포화
    { observer: 127, target: 0, diff: 4 },
    { observer: 0, target: 127, diff: -4 },
    // 절사 — 3/4 = 0, 7/4 = 1.
    { observer: 7, target: 3, diff: 1 },
    { observer: 3, target: 4, diff: -1 },
  ])('관찰자 $observer, 대상 $target → $diff', ({ observer, target, diff }) => {
    expect(computeConsider(observer, target)).toBe(diff)
  })

  it('음수 레벨 절사에서도 -0이 아닌 0을 낸다', () => {
    expect(Object.is(computeConsider(-1, 0), 0)).toBe(true)
  })

  it('결과는 늘 −4..4 정수다(property)', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (observer, target) => {
        const diff = computeConsider(observer, target)
        expect(Number.isInteger(diff)).toBe(true)
        expect(diff).toBeGreaterThanOrEqual(-4)
        expect(diff).toBeLessThanOrEqual(4)
      }),
    )
  })
})

describe('isMirrorName — 거울 판정(command2.c:168)', () => {
  it.each([
    { creature: '마리', observer: '마리오', mirror: true },
    { creature: '마리오', observer: '마리오', mirror: true },
    { creature: '노동자', observer: '마리오', mirror: false },
    { creature: '마리오네트', observer: '마리오', mirror: false },
    // strncmp 길이 0은 늘 같다.
    { creature: '', observer: '마리오', mirror: true },
  ])('$creature vs $observer → $mirror', ({ creature, observer, mirror }) => {
    expect(isMirrorName(creature, observer)).toBe(mirror)
  })
})

describe('monsterGlow — 몬스터·자신 광채(command2.c:193-200)', () => {
  it.each([
    { alignment: -1, knows: true, glow: 'red' },
    { alignment: -500, knows: true, glow: 'red' },
    { alignment: 1, knows: true, glow: 'blue' },
    { alignment: 500, knows: true, glow: 'blue' },
    { alignment: 0, knows: true, glow: null },
    { alignment: -1, knows: false, glow: null },
    { alignment: 1, knows: false, glow: null },
  ])('성향 $alignment, PKNOWA $knows → $glow', ({ alignment, knows, glow }) => {
    expect(monsterGlow(alignment, knows)).toBe(glow)
  })
})

describe('playerGlow — 사람 광채(command2.c:254-261, D7 쿼크 보존)', () => {
  it.each([
    { alignment: 1, knows: true, glow: 'blue' },
    { alignment: 2, knows: true, glow: 'blue' },
    { alignment: 0, knows: true, glow: 'blue' },
    { alignment: -100, knows: true, glow: 'blue' },
    { alignment: 100, knows: true, glow: 'blue' },
    { alignment: -101, knows: true, glow: null },
    { alignment: 101, knows: true, glow: null },
    { alignment: 1, knows: false, glow: null },
  ])('성향 $alignment, PKNOWA $knows → $glow', ({ alignment, knows, glow }) => {
    expect(playerGlow(alignment, knows)).toBe(glow)
  })
})

describe('성향 경계(원본 임계값)', () => {
  // command2.c:193-200 — 자신(몬스터 갈래) 광채: 음수 red, 0 없음, 양수 blue.
  it.each([
    { alignment: -1, glow: 'red' },
    { alignment: 0, glow: null },
    { alignment: 1, glow: 'blue' },
  ])('자신 광채·성향 $alignment → $glow', ({ alignment, glow }) => {
    expect(monsterGlow(alignment, true)).toBe(glow)
  })

  // command2.c:254-261 — 사람 광채: -100 <= 성향 < 101이면 blue, 그 밖은 없음.
  it.each([
    { alignment: -101, glow: null },
    { alignment: -100, glow: 'blue' },
    { alignment: 100, glow: 'blue' },
    { alignment: 101, glow: null },
  ])('사람 광채·성향 $alignment → $glow', ({ alignment, glow }) => {
    expect(playerGlow(alignment, true)).toBe(glow)
  })
})
