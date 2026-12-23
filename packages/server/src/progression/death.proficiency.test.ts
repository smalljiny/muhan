import { describe, expect, it } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { applyPlayerDeath } from './death.js'

/**
 * applyPlayerDeath의 숙련 손실(creature.c:415-454) — 줄일 양은 `숙련 합 − 손실 뒤 경험치 − 1024`다.
 *
 * 기대값은 combat.md "하향" 표와 손 계산에서 온 리터럴이다. 한 칸에만 값이 있으면 9가 남을 때까지 그 칸에서 빠지므로
 * 결과는 `경험치 + 1024 + 9`다.
 */

const NOW = 1000

describe('applyPlayerDeath — 숙련 손실', () => {
  it('몬스터에게 죽으면 손실 뒤 경험치를 기준으로 줄인다', () => {
    const char = makeCharacter({
      level: 20,
      experience: 1_000_000,
      weaponProficiency: [1_000_000, 0, 0, 0, 0],
    })

    const result = applyPlayerDeath(char, NOW)

    expect(result.experience).toBe(933_334)
    expect(result.weaponProficiency).toEqual([934_367, 0, 0, 0, 0])
    expect(result.realm).toEqual([0, 0, 0, 0])
  })

  it('레벨 하한으로 되끌어올린 경험치를 기준으로 줄인다', () => {
    // 레벨 10의 하한은 1024다. 1024 − 51 = 973이 하한으로 돌아오므로 973이 아니라 1024에서 센다.
    const char = makeCharacter({
      level: 10,
      experience: 1024,
      weaponProficiency: [3000, 0, 0, 0, 0],
    })

    const result = applyPlayerDeath(char, NOW)

    expect(result.experience).toBe(1024)
    expect(result.weaponProficiency).toEqual([2057, 0, 0, 0, 0])
  })

  it('숙련 합이 손실 뒤 경험치 + 1024를 넘지 않으면 그대로다', () => {
    const char = makeCharacter({
      level: 10,
      experience: 100_000,
      weaponProficiency: [96_024, 0, 0, 0, 0],
    })

    const result = applyPlayerDeath(char, NOW)

    expect(result.experience).toBe(95_000)
    expect(result.weaponProficiency).toEqual([96_024, 0, 0, 0, 0])
  })

  it('사람에게 죽으면 경험치는 그대로이고 숙련만 준다', () => {
    const char = makeCharacter({
      level: 20,
      experience: 1_000_000,
      weaponProficiency: [1024, 0, 0, 0, 0],
      realm: [0, 0, 5_000_000, 0],
    })

    const result = applyPlayerDeath(char, NOW, { killedBy: 'player' })

    expect(result.experience).toBe(1_000_000)
    expect(result.weaponProficiency).toEqual([1024, 0, 0, 0, 0])
    expect(result.realm).toEqual([0, 0, 1_001_032, 0])
  })

  it('아홉 칸이 모두 0이면 도 칸을 1024로 올린다', () => {
    const char = makeCharacter({ weaponProficiency: [0, 0, 0, 0, 0] })

    expect(applyPlayerDeath(char, NOW).weaponProficiency).toEqual([1024, 0, 0, 0, 0])
  })

  it('입력 문서를 바꾸지 않는다', () => {
    const char = makeCharacter({
      experience: 0,
      weaponProficiency: [500_000, 20_000, 0, 0, 0],
      realm: [0, 0, 3_000_000, 0],
    })
    const before = structuredClone(char)

    applyPlayerDeath(char, NOW)

    expect(char).toEqual(before)
  })
})

describe('applyPlayerDeath — 대련장', () => {
  const rich = makeCharacter({
    level: 20,
    experience: 1_000_000,
    weaponProficiency: [1_000_000, 0, 0, 0, 0],
    realm: [0, 0, 3_000_000, 0],
  })

  it('몬스터에게 죽으면 경험치만 줄고 숙련은 그대로다', () => {
    const result = applyPlayerDeath(rich, NOW, { survivalRoom: true })

    expect(result.experience).toBe(933_334)
    expect(result.weaponProficiency).toEqual([1_000_000, 0, 0, 0, 0])
    expect(result.realm).toEqual([0, 0, 3_000_000, 0])
  })

  it('사람에게 죽으면 경험치와 숙련이 모두 그대로다', () => {
    const result = applyPlayerDeath(rich, NOW, { killedBy: 'player', survivalRoom: true })

    expect(result.experience).toBe(1_000_000)
    expect(result.weaponProficiency).toEqual([1_000_000, 0, 0, 0, 0])
    expect(result.realm).toEqual([0, 0, 3_000_000, 0])
  })

  it('survivalRoom이 false면 줄인다', () => {
    const result = applyPlayerDeath(rich, NOW, { survivalRoom: false })

    expect(result.realm[2]).toBeLessThan(3_000_000)
  })
})
