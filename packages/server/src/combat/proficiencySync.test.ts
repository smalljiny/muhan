import { describe, expect, it } from 'vitest'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { assemblePlayerCombatState } from './assemblePlayerCombatState.js'
import { FIGHTER } from './constants.js'
import type { WeaponDamage } from './playerState.js'
import { syncProficiency } from './proficiencySync.js'

/** 등록된 전투상태의 숙련 값을 문서에 맞추는 대입. 검사의 환산은 1024 → 20, 16000 → 50이다. */

const character = makeCharacter({
  class: FIGHTER,
  weaponProficiency: [16_000, 0, 1024, 0, 0],
  realm: [1, 2, 3, 4],
})

const WEAPON: WeaponDamage = { ndice: 1, sdice: 6, pdice: 0, adjustment: 0, proficiency: 77 }

function stateWith(weapon: WeaponDamage | null) {
  const old = makeCharacter({ class: FIGHTER })
  return { ...assemblePlayerCombatState({ character: old, inventory: [] }, ''), weapon }
}

describe('syncProficiency', () => {
  it('든 무기 칸·봉 환산값과 영역을 같은 객체에 대입한다', () => {
    const state = stateWith({ ...WEAPON, proficiencyIndex: 0 })
    const { weapon } = state
    const before = structuredClone(state)

    syncProficiency(state, character)

    expect(state.weapon).toBe(weapon)
    expect(state).toEqual({
      ...before,
      weapon: { ...WEAPON, proficiencyIndex: 0, proficiency: 50 },
      bareHandProficiency: 20,
      realm: [1, 2, 3, 4],
    })
  })

  it('맨손이면 봉 환산값과 영역만 대입한다', () => {
    const state = stateWith(null)
    syncProficiency(state, character)
    expect(state.weapon).toBeNull()
    expect(state.bareHandProficiency).toBe(20)
    expect(state.realm).toEqual([1, 2, 3, 4])
  })

  it('숙련 칸을 모르는 무기의 환산값은 건너뛴다', () => {
    const state = stateWith(WEAPON)
    syncProficiency(state, character)
    expect(state.weapon?.proficiency).toBe(77)
    expect(state.bareHandProficiency).toBe(20)
  })
})
