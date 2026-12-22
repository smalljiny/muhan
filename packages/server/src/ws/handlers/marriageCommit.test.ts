import { describe, expect, it, vi } from 'vitest'
import type { Character } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
} from '../../world/liveCharacterRegistry.js'
import { commitSpouse } from './marriageCommit.js'

/** 배우자 반영 — 전투상태 hp·mp를 되쓴 문서에 배우자 이름을 적고 한 번 마킹한다(marriage-commands 스펙 §3.4). */

const ID = 'char-1'

function setup(overrides: Partial<Character> = {}, inventory: LiveCharacter['inventory'] = []) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
  const live = { character: makeCharacter({ _id: ID, ...overrides }), inventory }
  liveRegistry.register(live)
  const deps = { liveRegistry, combatRegistry, markCharacterDirty }
  /** 전투 중이라 문서보다 hp·mp가 낮은 전투상태를 등록한다. */
  const fight = (hpCurrent: number, mpCurrent: number): void => {
    const flags = composeCharacterFlags(live.character, 0)
    const state = assemblePlayerCombatState(live, flags)
    combatRegistry.register({ ...state, hpCurrent, mpCurrent })
  }
  return { deps, live, liveRegistry, markCharacterDirty, fight }
}

describe('commitSpouse', () => {
  it('전투상태가 있으면 현재 hp·mp를 문서에 되쓰고 배우자를 적는다', () => {
    const h = setup({ hpCurrent: 40, mpCurrent: 15 })
    h.fight(7, 3)

    commitSpouse(h.deps, h.live, '직녀')

    expect(h.liveRegistry.get(ID)?.character).toEqual({
      ...h.live.character,
      hpCurrent: 7,
      mpCurrent: 3,
      spouseName: '직녀',
    })
  })

  it('전투상태가 없으면 문서의 hp·mp를 그대로 둔다', () => {
    const h = setup({ hpCurrent: 40, mpCurrent: 15 })

    commitSpouse(h.deps, h.live, '직녀')

    expect(h.liveRegistry.get(ID)?.character).toEqual({ ...h.live.character, spouseName: '직녀' })
  })

  it('null은 배우자를 지운다', () => {
    const h = setup({ spouseName: '직녀' })

    commitSpouse(h.deps, h.live, null)

    expect(h.liveRegistry.get(ID)?.character.spouseName).toBeNull()
  })

  it('등록한 문서로 한 번만 마킹한다', () => {
    const h = setup()

    commitSpouse(h.deps, h.live, '직녀')

    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ID, h.liveRegistry.get(ID)?.character)
  })

  it('입력 문서를 바꾸지 않고 소지품을 유지한다', () => {
    const inventory = [makeObjectInstance()]
    const h = setup({}, inventory)
    h.fight(7, 3)
    const before = structuredClone(h.live.character)

    commitSpouse(h.deps, h.live, '직녀')

    expect(h.live.character).toEqual(before)
    expect(h.liveRegistry.get(ID)?.inventory).toBe(inventory)
  })
})
