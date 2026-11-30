import { describe, it, expect } from 'vitest'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { grantBlind, INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PBLIND } from '../world/hexFlags.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { refreshCombatState } from './refreshCombatState.js'

/**
 * 전투상태 재조립 헬퍼 — 라이브 문서가 바뀐 뒤(상태이상 부여·health-pulse) 등록된 전투상태를 flags 재합성 +
 * carry 보존으로 다시 만든다. 레지스트리는 실물을 쓴다(등록 여부가 계약이다).
 */

const ID = 'char-1'
const NOW = 100
const objectTemplates = new Map()

function liveOf(character = makeCharacter({ _id: ID })): LiveCharacter {
  return { character, inventory: [] }
}

describe('refreshCombatState', () => {
  it('등록된 전투상태가 없으면 조립·등록하지 않고 undefined를 반환한다', () => {
    const combatRegistry = createCombatRegistry()

    expect(refreshCombatState({ combatRegistry, objectTemplates }, liveOf(), NOW)).toBeUndefined()
    expect(combatRegistry.has(ID)).toBe(false)
  })

  it('라이브 문서로 flags·파생값을 다시 만들고 hp·mp·nextAttackAt은 등록 상태에서 이어받아 등록한다', () => {
    const combatRegistry = createCombatRegistry()
    combatRegistry.register({
      ...assemblePlayerCombatState(liveOf(), objectTemplates, NO_FLAGS),
      hpCurrent: 3,
      mpCurrent: 1,
      nextAttackAt: 107,
    })
    const changed = liveOf(grantBlind(makeCharacter({ _id: ID, level: 9 }), INDEFINITE_UNTIL))

    const state = refreshCombatState({ combatRegistry, objectTemplates }, changed, NOW)

    expect(state).toBeDefined()
    expect(combatRegistry.get(ID)).toBe(state)
    expect(F_ISSET(state?.flags ?? NO_FLAGS, PBLIND)).toBe(true)
    expect(state?.level).toBe(9)
    expect(state).toMatchObject({ hpCurrent: 3, mpCurrent: 1, nextAttackAt: 107 })
  })
})
