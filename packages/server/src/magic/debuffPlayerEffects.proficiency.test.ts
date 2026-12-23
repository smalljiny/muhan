import { describe, expect, it } from 'vitest'
import type { Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { applyDebuffToPlayer } from './debuffPlayerEffects.js'

/** 사람이 맞은 백치술의 숙련 손실(magic7.c:521 `lower_prof`). 기대값은 combat.md "하향" 표다. */

const NOW = 5000

const BEFORE = {
  weaponProficiency: [100_000, 1000, 0, 0, 0],
  realm: [500, 0, 0, 20_000],
} satisfies Partial<Character>

const drain = (victim: Character, expLoss: number) =>
  applyDebuffToPlayer(victim, 'drainExp', { applied: true, expLoss }, NOW)

describe('applyDebuffToPlayer — 백치술 숙련 손실', () => {
  it.each([
    [5000, [99_445, 445, 0, 0, 0], [0, 0, 0, 16_610]],
    [60, [99_994, 994, 0, 0, 0], [488, 0, 0, 19_964]],
    [9, [100_000, 1000, 0, 0, 0], [500, 0, 0, 20_000]],
  ])('경험치 %i를 잃으면 그만큼 줄고 레벨은 그대로다', (expLoss, weaponProficiency, realm) => {
    const victim = makeCharacter({ ...BEFORE, level: 30, experience: 8000 })
    expect(drain(victim, expLoss)).toEqual({
      character: { ...victim, experience: 8000 - expLoss, weaponProficiency, realm },
      addCasterCharm: false,
    })
  })

  it('잃은 경험치가 0이면 숙련이 그대로이고 숙련 필드도 생기지 않는다', () => {
    const victim = makeCharacter({ weapon: 3, realm: [500, 0, 0, 20_000] })
    const { character } = drain(victim, 0)
    expect(character).toEqual(victim)
    expect(character).not.toHaveProperty('weaponProficiency')
  })

  it('입력을 바꾸지 않는다', () => {
    const victim = makeCharacter({ ...BEFORE, experience: 8000 })
    const snapshot = structuredClone(victim)
    drain(victim, 5000)
    expect(victim).toEqual(snapshot)
  })
})
