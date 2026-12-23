import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { BARE_HAND_INDEX, proficiencyPercentOf } from '../combat/buildStatContext.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { POLE, WIELD, WIELD_SLOT } from '../items/taxonomy.js'
import { lowerProficiency } from '../progression/proficiencyLoss.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { createExperienceDrain } from './experienceDrain.js'

/** 흡수 차감 — 라이브 문서의 경험치·숙련, 같은 전투상태 객체 대입, 저장 표시(스펙 §3.2). */

const ID = 'char-1'
const EXPERIENCE = 100_000
/** 환산값이 눈에 띄게 바뀌도록 실제 흡수보다 크게 잡은 양. */
const ROLLED = 27_000
const POLE_INDEX = 3

function setup(overrides: Partial<Character> = {}) {
  const live = {
    character: makeCharacter({
      _id: ID,
      experience: EXPERIENCE,
      weaponProficiency: [0, 0, 9000, 20_000, 0],
      realm: [5000, 0, 0, 300],
      ...overrides,
    }),
    inventory: [
      makeObjectInstance({
        type: POLE,
        wearflag: WIELD,
        slot: WIELD_SLOT,
        equipped: true,
        ndice: 1,
        sdice: 6,
      }),
    ],
  }
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  liveRegistry.register(live)
  const state = assemblePlayerCombatState(live, '')
  combatRegistry.register(state)
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const logger = { error: vi.fn() }
  const deps = { liveRegistry, combatRegistry, markCharacterDirty, logger }
  return { ...deps, live, state, drain: createExperienceDrain(deps) }
}

/** 기대 문서 — 경험치를 빼고 같은 양으로 숙련을 줄인다. */
function drainedDocument(character: Character, amount: number): Character {
  return lowerProficiency({ ...character, experience: character.experience - amount }, amount)
}

describe('createExperienceDrain', () => {
  it('굴린 양만큼 경험치와 숙련을 줄여 등록하고 저장 표시를 한 번 한다', () => {
    const w = setup()
    const before = structuredClone(w.live)
    const expected = drainedDocument(w.live.character, ROLLED)
    expect(expected.weaponProficiency).not.toEqual(before.character.weaponProficiency)

    expect(w.drain(ID, ROLLED)).toBe(ROLLED)

    const after = w.liveRegistry.get(ID)
    expect(after?.character).toEqual(expected)
    expect(after?.character.experience).toBe(EXPERIENCE - ROLLED)
    expect(after?.inventory).toBe(w.live.inventory)
    expect(w.live).toEqual(before)
    expect(w.markCharacterDirty.mock.calls).toEqual([[ID, after?.character]])
  })

  it('가진 경험치가 굴린 양보다 적으면 가진 만큼만 빼고, 숙련도 그 양으로 줄인다', () => {
    const w = setup({ experience: 120 })
    const expected = drainedDocument(w.live.character, 120)

    expect(w.drain(ID, 200)).toBe(120)

    expect(w.liveRegistry.get(ID)?.character).toEqual(expected)
    expect(w.liveRegistry.get(ID)?.character.experience).toBe(0)
  })

  it('경험치가 0이면 0을 돌려주고 문서와 저장 표시를 건드리지 않는다', () => {
    const w = setup({ experience: 0 })

    expect(w.drain(ID, ROLLED)).toBe(0)

    expect(w.liveRegistry.get(ID)?.character).toBe(w.live.character)
    expect(w.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('등록된 같은 전투상태에 환산값과 영역만 넣는다', () => {
    const w = setup()
    const before = structuredClone(w.state)

    w.drain(ID, ROLLED)

    const character = drainedDocument(w.live.character, ROLLED)
    const poleProficiency = proficiencyPercentOf(character, POLE_INDEX)
    expect(poleProficiency).not.toBe(before.weapon?.proficiency)
    expect(w.combatRegistry.get(ID)).toBe(w.state)
    // THAC0와 HP를 포함한 나머지는 그대로다.
    expect(w.state).toEqual({
      ...before,
      weapon: { ...before.weapon, proficiency: poleProficiency },
      bareHandProficiency: proficiencyPercentOf(character, BARE_HAND_INDEX),
      realm: character.realm,
    })
  })

  it('숙련이 바뀌지 않으면 전투상태를 읽지 않고 경험치만 뺀다', () => {
    const w = setup()
    const get = vi.spyOn(w.combatRegistry, 'get')

    // 남은 양이 9 이하면 원본처럼 숙련을 나누지 않는다.
    expect(w.drain(ID, 9)).toBe(9)

    expect(get).not.toHaveBeenCalled()
    expect(w.liveRegistry.get(ID)?.character).toEqual({
      ...w.live.character,
      experience: EXPERIENCE - 9,
    })
    expect(w.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('라이브 엔트리가 없으면 0이고 아무것도 하지 않는다', () => {
    const w = setup()

    expect(w.drain('gone', ROLLED)).toBe(0)

    expect(w.liveRegistry.get('gone')).toBeUndefined()
    expect(w.markCharacterDirty).not.toHaveBeenCalled()
    expect(w.logger.error).not.toHaveBeenCalled()
  })

  it('전투상태가 없어도 문서와 저장 표시는 남는다', () => {
    const w = setup()
    w.combatRegistry.remove(ID)

    expect(w.drain(ID, ROLLED)).toBe(ROLLED)

    expect(w.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(w.logger.error).not.toHaveBeenCalled()
  })
})

describe('createExperienceDrain — 실패 격리', () => {
  const boom = new Error('실패')
  const fail = (): never => {
    throw boom
  }

  it.each(['get', 'register'] as const)(
    '라이브 레지스트리의 %s가 던지면 0이고 전투상태와 저장 표시를 건드리지 않는다',
    (method) => {
      const w = setup()
      const before = structuredClone(w.state)
      vi.spyOn(w.liveRegistry, method).mockImplementation(fail)

      expect(w.drain(ID, ROLLED)).toBe(0)

      expect(w.state).toEqual(before)
      expect(w.markCharacterDirty).not.toHaveBeenCalled()
      expect(w.logger.error).toHaveBeenCalledTimes(1)
      expect(w.logger.error.mock.calls[0]?.[0]).toMatchObject({ err: boom, characterId: ID })
    },
  )

  it('전투상태 동기화가 던져도 저장 표시를 하고 뺀 양을 돌려준다', () => {
    const w = setup()
    vi.spyOn(w.combatRegistry, 'get').mockImplementation(fail)

    expect(w.drain(ID, ROLLED)).toBe(ROLLED)

    expect(w.markCharacterDirty.mock.calls).toEqual([[ID, w.liveRegistry.get(ID)?.character]])
    expect(w.logger.error).toHaveBeenCalledTimes(1)
  })

  it('저장 표시가 던져도 뺀 양을 돌려주고 줄어든 라이브 문서는 남는다', () => {
    const w = setup()
    w.markCharacterDirty.mockImplementation(fail)

    expect(w.drain(ID, ROLLED)).toBe(ROLLED)

    expect(w.liveRegistry.get(ID)?.character.experience).toBe(EXPERIENCE - ROLLED)
    expect(w.logger.error).toHaveBeenCalledTimes(1)
  })

  it('로거까지 던져도 밖으로 새지 않는다', () => {
    const w = setup()
    vi.spyOn(w.liveRegistry, 'get').mockImplementation(fail)
    w.logger.error.mockImplementation(fail)

    expect(w.drain(ID, ROLLED)).toBe(0)
  })
})
