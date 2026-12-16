import { describe, it, expect } from 'vitest'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { FIGHTER, MAGE } from '../combat/constants.js'
import { spellCooldownSeconds } from '../magic/castCooldown.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { stampSpellCooldown } from './stampSpellCooldown.js'

/**
 * 시전 성공 대기시간 기록 — 반영이 끝난 등록 상태(없으면 실행에 쓴 상태)에 `nextCastAt = now + 간격`을 쓴다.
 * 레지스트리는 실물을 쓴다(어느 객체에 쓰느냐가 계약이다).
 */

const ID = 'char-1'
const NOW = 100

const stateOf = (cls: number) =>
  assemblePlayerCombatState(
    { character: makeCharacter({ _id: ID, class: cls }), inventory: [] },
    NO_FLAGS,
  )

describe('stampSpellCooldown', () => {
  it('등록 상태가 있으면 그 상태에 now + 시전자 클래스 간격을 쓴다', () => {
    const combatRegistry = createCombatRegistry()
    const executed = stateOf(MAGE)
    const registered = stateOf(MAGE)
    combatRegistry.register(registered)

    stampSpellCooldown({ combatRegistry }, ID, executed, NOW)

    expect(registered.nextCastAt).toBe(NOW + spellCooldownSeconds(MAGE))
    expect(executed.nextCastAt).toBe(0)
  })

  it('등록 상태가 없으면 실행에 쓴 상태에 써서 대기시간이 우회되지 않게 한다', () => {
    const combatRegistry = createCombatRegistry()
    const executed = stateOf(FIGHTER)

    stampSpellCooldown({ combatRegistry }, ID, executed, NOW)

    expect(executed.nextCastAt).toBe(NOW + spellCooldownSeconds(FIGHTER))
  })
})
