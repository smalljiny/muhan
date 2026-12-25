import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { writeBackCaster } from './writeBackCaster.js'

/**
 * 시전자 되쓰기 — 라이브 재조회 → `applyVitals`(HP·MP) → (선택) 문서 변환 → 라이브 register → 전투상태 재조립 →
 * 마킹 1회. 레지스트리는 실물을 쓴다.
 */

const ID = 'char-1'
const NOW = 100

function harness(character: Character = makeCharacter({ _id: ID, hpCurrent: 40, mpCurrent: 30 })) {
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register({ character, inventory: [] })
  const combatRegistry = createCombatRegistry()
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const state = assemblePlayerCombatState({ character, inventory: [] }, NO_FLAGS)
  combatRegistry.register(state)
  return { deps: { liveRegistry, combatRegistry, markCharacterDirty }, state }
}

describe('writeBackCaster', () => {
  it('전투상태 HP·MP를 문서에 옮겨 라이브에 등록하고 재조립·마킹 1회 뒤 문서를 돌려준다', () => {
    const { deps, state } = harness()
    state.hpCurrent = 12
    state.mpCurrent = 7

    const character = writeBackCaster(deps, ID, state, NOW)

    expect(character).toMatchObject({ hpCurrent: 12, mpCurrent: 7 })
    expect(deps.liveRegistry.get(ID)?.character).toBe(character)
    expect(deps.combatRegistry.get(ID)).not.toBe(state)
    expect(deps.combatRegistry.get(ID)?.mpCurrent).toBe(7)
    expect(deps.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(deps.markCharacterDirty).toHaveBeenCalledWith(ID, character)
  })

  it('변환을 주면 HP·MP를 옮긴 문서에 적용한 결과를 쓴다', () => {
    const { deps, state } = harness()
    state.mpCurrent = 5

    const character = writeBackCaster(deps, ID, state, NOW, (doc) => ({ ...doc, experience: 999 }))

    expect(character).toMatchObject({ mpCurrent: 5, experience: 999 })
    expect(deps.liveRegistry.get(ID)?.character.experience).toBe(999)
  })

  it('라이브 재조회에 실패하면 아무것도 쓰지 않고 undefined를 돌려준다', () => {
    const { deps, state } = harness()
    const liveRegistry = { get: vi.fn(() => undefined), register: vi.fn() }

    const result = writeBackCaster({ ...deps, liveRegistry }, ID, state, NOW)

    expect(result).toBeUndefined()
    expect(liveRegistry.register).not.toHaveBeenCalled()
    expect(deps.combatRegistry.get(ID)).toBe(state)
    expect(deps.markCharacterDirty).not.toHaveBeenCalled()
  })
})
