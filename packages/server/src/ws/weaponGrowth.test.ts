import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { BLUNT, POLE, WIELD, WIELD_SLOT } from '../items/taxonomy.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { createWeaponGrowth } from './weaponGrowth.js'

/** 성장 확정 — 라이브 문서 등록, 같은 전투상태 객체 대입, 저장 표시(스펙 §3.4). */

const ID = 'char-1'
/** 검사의 환산값이 0인 누적값에서 20%가 되는 양(임계 1024). */
const TO_TWENTY_PERCENT = 1024

function liveWith(weaponType: number | null, overrides: Partial<Character> = {}): LiveCharacter {
  const weapon = makeObjectInstance({
    type: weaponType ?? 0,
    wearflag: WIELD,
    slot: WIELD_SLOT,
    equipped: true,
    ndice: 1,
    sdice: 6,
  })
  return {
    character: makeCharacter({ _id: ID, ...overrides }),
    inventory: weaponType === null ? [] : [weapon],
  }
}

function setup(live: LiveCharacter) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  liveRegistry.register(live)
  const state = assemblePlayerCombatState(live, '')
  combatRegistry.register(state)
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const logger = { error: vi.fn() }
  const deps = { liveRegistry, combatRegistry, markCharacterDirty, logger }
  return { ...deps, deps, state, grow: createWeaponGrowth(deps) }
}

describe('createWeaponGrowth', () => {
  it('오른 문서를 등록하고 그 문서로 저장 표시를 한 번 한다', () => {
    const live = liveWith(POLE)
    const w = setup(live)

    w.grow(ID, 3, 40)

    const after = w.liveRegistry.get(ID)
    expect(after?.character).toEqual({ ...live.character, weaponProficiency: [0, 0, 0, 40, 0] })
    expect(after?.inventory).toBe(live.inventory)
    expect(live.character.weaponProficiency).toBeUndefined()
    expect(w.markCharacterDirty.mock.calls).toEqual([[ID, after?.character]])
  })

  it('부를 때마다 라이브를 다시 읽어 사이에 바뀐 필드를 지킨다', () => {
    const w = setup(liveWith(POLE))
    w.grow(ID, 3, 40)
    const between = w.liveRegistry.get(ID)
    if (between === undefined) throw new Error('라이브 엔트리 없음')
    w.liveRegistry.register({
      ...between,
      character: { ...between.character, experience: 777 },
    })

    w.grow(ID, 3, 2)

    expect(w.liveRegistry.get(ID)?.character).toMatchObject({
      experience: 777,
      weaponProficiency: [0, 0, 0, 42, 0],
    })
  })

  it('든 무기의 칸이 오르면 등록된 전투상태 객체의 환산값만 바꾼다', () => {
    const w = setup(liveWith(POLE))
    const register = vi.spyOn(w.combatRegistry, 'register')
    const before = structuredClone(w.state)

    w.grow(ID, 3, TO_TWENTY_PERCENT)

    expect(w.combatRegistry.get(ID)).toBe(w.state)
    expect(register).not.toHaveBeenCalled()
    // THAC0도 그대로다 — 원본처럼 다음 조립에서 바뀐다(D6).
    expect(w.state).toEqual({ ...before, weapon: { ...before.weapon, proficiency: 20 } })
  })

  it('든 무기와 다른 칸이 오르면 전투상태는 그대로다', () => {
    const w = setup(liveWith(POLE))
    const before = structuredClone(w.state)

    w.grow(ID, 0, TO_TWENTY_PERCENT)

    expect(w.state).toEqual(before)
    expect(w.liveRegistry.get(ID)?.character.weaponProficiency).toEqual([1024, 0, 0, 0, 0])
  })

  it('봉 칸이 오르면 맨손 환산값도 바뀐다', () => {
    const w = setup(liveWith(BLUNT))

    w.grow(ID, 2, TO_TWENTY_PERCENT)

    expect(w.state.weapon?.proficiency).toBe(20)
    expect(w.state.bareHandProficiency).toBe(20)
  })

  it('다른 무기를 들었거나 맨손이어도 봉 칸은 맨손 환산값에 반영된다', () => {
    const armed = setup(liveWith(POLE))
    const bare = setup(liveWith(null))

    armed.grow(ID, 2, TO_TWENTY_PERCENT)
    bare.grow(ID, 2, TO_TWENTY_PERCENT)

    expect(armed.state).toMatchObject({ bareHandProficiency: 20, weapon: { proficiency: 0 } })
    expect(bare.state).toMatchObject({ bareHandProficiency: 20, weapon: null })
  })

  it('라이브 엔트리가 없으면 아무것도 하지 않는다', () => {
    const w = setup(liveWith(POLE))

    w.grow('gone', 3, 40)

    expect(w.liveRegistry.get('gone')).toBeUndefined()
    expect(w.markCharacterDirty).not.toHaveBeenCalled()
    expect(w.logger.error).not.toHaveBeenCalled()
  })

  it('전투상태가 없어도 문서와 저장 표시는 남는다', () => {
    const w = setup(liveWith(POLE))
    w.combatRegistry.remove(ID)

    w.grow(ID, 3, 40)

    expect(w.liveRegistry.get(ID)?.character.weaponProficiency).toEqual([0, 0, 0, 40, 0])
    expect(w.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(w.logger.error).not.toHaveBeenCalled()
  })
})

describe('createWeaponGrowth — 실패 격리', () => {
  const boom = new Error('실패')
  const fail = (): never => {
    throw boom
  }

  it('라이브 조회가 던지면 한 번 기록하고 등록과 저장 표시를 하지 않는다', () => {
    const w = setup(liveWith(POLE))
    const register = vi.spyOn(w.liveRegistry, 'register')
    vi.spyOn(w.liveRegistry, 'get').mockImplementation(fail)

    expect(() => w.grow(ID, 3, TO_TWENTY_PERCENT)).not.toThrow()

    expect(register).not.toHaveBeenCalled()
    expect(w.state.weapon?.proficiency).toBe(0)
    expect(w.markCharacterDirty).not.toHaveBeenCalled()
    expect(w.logger.error).toHaveBeenCalledTimes(1)
    expect(w.logger.error.mock.calls[0]?.[0]).toMatchObject({ err: boom, characterId: ID })
  })

  it('성장 계산이 던지면 한 번 기록하고 등록과 저장 표시를 하지 않는다', () => {
    const w = setup(liveWith(POLE))
    // 누적값이 null로 깨진 문서는 다섯 칸을 펼칠 때 실제로 던진다. 픽스처가 스키마로 거르므로 만든 뒤에 깨뜨린다.
    const broken = null as unknown as Character['weaponProficiency']
    const sound = liveWith(POLE)
    const live = { ...sound, character: { ...sound.character, weaponProficiency: broken } }
    w.liveRegistry.register(live)
    const register = vi.spyOn(w.liveRegistry, 'register')

    expect(() => w.grow(ID, 3, TO_TWENTY_PERCENT)).not.toThrow()

    expect(register).not.toHaveBeenCalled()
    expect(w.liveRegistry.get(ID)).toBe(live)
    expect(w.state.weapon?.proficiency).toBe(0)
    expect(w.markCharacterDirty).not.toHaveBeenCalled()
    expect(w.logger.error).toHaveBeenCalledTimes(1)
    expect(w.logger.error.mock.calls[0]?.[0]).toMatchObject({ characterId: ID })
    expect(w.logger.error.mock.calls[0]?.[0]).toHaveProperty('err.name', 'TypeError')
  })

  it('등록이 던지면 기록만 하고 전투상태와 저장 표시를 건드리지 않는다', () => {
    const w = setup(liveWith(POLE))
    vi.spyOn(w.liveRegistry, 'register').mockImplementation(fail)

    expect(() => w.grow(ID, 3, TO_TWENTY_PERCENT)).not.toThrow()

    expect(w.state.weapon?.proficiency).toBe(0)
    expect(w.markCharacterDirty).not.toHaveBeenCalled()
    expect(w.logger.error).toHaveBeenCalledTimes(1)
    expect(w.logger.error.mock.calls[0]?.[0]).toMatchObject({ err: boom, characterId: ID })
  })

  it('전투상태 대입이 던져도 저장 표시는 한다', () => {
    const w = setup(liveWith(POLE))
    vi.spyOn(w.combatRegistry, 'get').mockImplementation(fail)

    expect(() => w.grow(ID, 3, 40)).not.toThrow()

    expect(w.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(w.logger.error).toHaveBeenCalledTimes(1)
  })

  it('저장 표시가 던지면 기록하고, 오른 라이브 문서는 남는다', () => {
    const w = setup(liveWith(POLE))
    w.markCharacterDirty.mockImplementation(fail)

    expect(() => w.grow(ID, 3, 40)).not.toThrow()

    expect(w.liveRegistry.get(ID)?.character.weaponProficiency).toEqual([0, 0, 0, 40, 0])
    expect(w.logger.error).toHaveBeenCalledTimes(1)
  })

  it('로거까지 던져도 밖으로 새지 않는다', () => {
    const w = setup(liveWith(POLE))
    w.markCharacterDirty.mockImplementation(fail)
    w.logger.error.mockImplementation(fail)

    expect(() => w.grow(ID, 3, 40)).not.toThrow()
  })
})
