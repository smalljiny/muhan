import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { ARMOR, SHARP, WIELD, WIELD_SLOT } from '../items/taxonomy.js'
import type { MarkObjectDirty } from '../save/markObjectDirty.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { PSLAYE } from '../world/hexFlags.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { createWeaponDrop } from './weaponDrop.js'

/** 무기 떨굼 확정 — 착용 해제 등록, 같은 전투상태 객체 대입, 저장 표시(스펙 §3). */

const ID = 'char-1'

/** 명중 보정과 방어도를 함께 주어, 벗으면 thaco와 armor가 모두 달라진다. */
const sword = makeObjectInstance({
  _id: 'sword',
  type: SHARP,
  wearflag: WIELD,
  slot: WIELD_SLOT,
  equipped: true,
  ndice: 1,
  sdice: 6,
  adjustment: 3,
  armor: 20,
})
const plate = makeObjectInstance({ _id: 'plate', type: ARMOR, slot: 0, equipped: true, armor: 10 })
const potion = makeObjectInstance({ _id: 'potion' })
const dropped = { ...sword, equipped: false, slot: null }

const armed: LiveCharacter = {
  character: makeCharacter({ _id: ID }),
  inventory: [plate, sword, potion],
}
const bare: LiveCharacter = { ...armed, inventory: [plate, dropped, potion] }

function setup(live: LiveCharacter = armed, flags = '') {
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register(live)
  const state = assemblePlayerCombatState(armed, flags)
  const markObjectDirty = vi.fn<MarkObjectDirty>()
  const logger = { error: vi.fn() }
  const drop = createWeaponDrop({ liveRegistry, markObjectDirty, logger })
  return { liveRegistry, state, before: structuredClone(state), markObjectDirty, logger, drop }
}

describe('createWeaponDrop', () => {
  it('무기를 소지품의 같은 자리에서 벗기고 그 문서로 저장 표시를 한 번 한다', () => {
    const w = setup()

    const result = w.drop(w.state)

    expect(result).toEqual(dropped)
    const after = w.liveRegistry.get(ID)
    expect(after?.inventory).toEqual([plate, dropped, potion])
    expect(after?.inventory[0]).toBe(plate)
    expect(after?.inventory[1]).toBe(result)
    expect(after?.inventory[2]).toBe(potion)
    expect(after?.character).toBe(armed.character)
    expect(armed.inventory[1]).toBe(sword)
    expect(sword.equipped).toBe(true)
    expect(w.markObjectDirty.mock.calls).toEqual([[result]])
    expect(w.logger.error).not.toHaveBeenCalled()
  })

  it('넘겨받은 전투상태의 무기를 비우고 명중 수치만 맨손 값으로 바꾼다', () => {
    const w = setup()
    const bareState = assemblePlayerCombatState(bare, '')

    w.drop(w.state)

    expect(w.state).toEqual({ ...w.before, weapon: null, thaco: bareState.thaco })
    expect(w.before.thaco).not.toBe(bareState.thaco)
    expect(w.before.armor).not.toBe(bareState.armor)
  })

  it('살기충전 중이면 새 명중 수치가 정확히 3 작다', () => {
    const plain = setup()
    const slaying = setup(armed, flagsHex(PSLAYE))

    plain.drop(plain.state)
    slaying.drop(slaying.state)

    expect(slaying.state.thaco).not.toBe(slaying.before.thaco)
    expect(slaying.state.thaco).toBe(plain.state.thaco - 3)
  })
})

describe('createWeaponDrop — 실패', () => {
  const boom = new Error('실패')
  const fail = (): never => {
    throw boom
  }

  function expectUntouched(w: ReturnType<typeof setup>, live: LiveCharacter | undefined): void {
    expect(w.drop(w.state)).toBeUndefined()

    expect(w.liveRegistry.get(ID)).toBe(live)
    expect(w.state).toEqual(w.before)
    expect(w.markObjectDirty).not.toHaveBeenCalled()
    expect(w.logger.error).toHaveBeenCalledTimes(1)
    expect(w.logger.error.mock.calls[0]?.[0]).toMatchObject({ characterId: ID })
  }

  it('라이브 문서가 없으면 기록하고 아무것도 바꾸지 않는다', () => {
    const w = setup()
    w.liveRegistry.remove(ID)

    expectUntouched(w, undefined)
  })

  it('든 무기가 없으면 기록하고 아무것도 바꾸지 않는다', () => {
    expectUntouched(setup(bare), bare)
  })

  it('조립이 던지면 기록하고 아무것도 바꾸지 않는다', () => {
    // 능력치가 null로 깨진 문서는 무기를 찾은 뒤 전투상태를 조립할 때 던진다.
    const stats = null as unknown as Character['stats']
    const broken: LiveCharacter = { ...armed, character: { ...armed.character, stats } }
    const w = setup(broken)

    expectUntouched(w, broken)
    expect(w.logger.error.mock.calls[0]?.[0]).toHaveProperty('err.name', 'TypeError')
  })

  it('등록이 던지면 기록하고 전투상태와 저장 표시를 건드리지 않는다', () => {
    const w = setup()
    vi.spyOn(w.liveRegistry, 'register').mockImplementation(fail)

    expectUntouched(w, armed)
    expect(w.logger.error.mock.calls[0]?.[0]).toMatchObject({ err: boom })
  })

  it('저장 표시가 던지면 기록하고 이미 벗긴 새 문서를 돌려준다', () => {
    const w = setup()
    w.markObjectDirty.mockImplementation(fail)

    expect(w.drop(w.state)).toEqual(dropped)

    expect(w.liveRegistry.get(ID)?.inventory[1]).toEqual(dropped)
    expect(w.state.weapon).toBeNull()
    expect(w.logger.error).toHaveBeenCalledTimes(1)
    expect(w.logger.error.mock.calls[0]?.[0]).toMatchObject({ err: boom, characterId: ID })
  })

  it('로거까지 던져도 밖으로 새지 않는다', () => {
    const marking = setup()
    marking.markObjectDirty.mockImplementation(fail)
    marking.logger.error.mockImplementation(fail)
    const missing = setup(bare)
    missing.logger.error.mockImplementation(fail)

    expect(marking.drop(marking.state)).toEqual(dropped)
    expect(missing.drop(missing.state)).toBeUndefined()
  })
})
