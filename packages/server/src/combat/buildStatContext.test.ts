import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { buildStatContext } from './buildStatContext.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { PPROTE } from '../world/hexFlags.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import {
  makeCharacter,
  SEED_STRENGTH as STRENGTH,
  SEED_DEXTERITY as DEXTERITY,
} from '../world/characterFixtures.testutil.js'

/**
 * buildStatContext — 전투(assemblePlayerCombatState)와 소지 판정(carryState)이 같이 쓰는
 * EffectiveStatContext 조립기. 장비 기여 + 힘·민첩·PPROTE·클래스·레벨을 싣는다.
 */

function makeLive(
  inventory: readonly ObjectInstance[],
  character = makeCharacter(),
): LiveCharacter {
  return { character, inventory }
}

describe('buildStatContext', () => {
  it('빈 인벤·플래그 없음이면 base 능력치와 장비 기여 0을 싣는다', () => {
    expect(buildStatContext(makeLive([]), NO_FLAGS)).toEqual({
      effectiveStrength: STRENGTH,
      effectiveDexterity: DEXTERITY,
      equipArmor: 0,
      protection: false,
      characterClass: 4,
      level: 7,
      weaponAdjustment: 0,
      weaponProficiency: 0,
    })
  })

  it('착용 방어구 armor 합과 WIELD 무기 adjustment를 장비 기여로 싣는다', () => {
    const armor = makeObjectInstance({ _id: 'a', armor: 5, slot: 0, equipped: true })
    const weapon = makeObjectInstance({
      _id: 'w',
      type: 0,
      armor: 1,
      adjustment: 4,
      slot: WIELD_SLOT,
      equipped: true,
    })
    const context = buildStatContext(makeLive([armor, weapon]), NO_FLAGS)
    expect(context.equipArmor).toBe(6)
    expect(context.weaponAdjustment).toBe(4)
  })

  it('미착용 아이템은 장비 기여에 들어가지 않는다', () => {
    const loose = makeObjectInstance({ _id: 'a', armor: 5, slot: 0, equipped: false })
    expect(buildStatContext(makeLive([loose]), NO_FLAGS).equipArmor).toBe(0)
  })

  it('PPROTE 비트가 있으면 protection이 true다', () => {
    expect(buildStatContext(makeLive([]), flagsHex(PPROTE)).protection).toBe(true)
  })

  it('캐릭터 문서의 힘·민첩·클래스·레벨을 그대로 싣는다', () => {
    const character = makeCharacter({ stats: [20, 3, 10, 10, 10], class: 2, level: 30 })
    const context = buildStatContext(makeLive([], character), NO_FLAGS)
    expect(context.effectiveStrength).toBe(20)
    expect(context.effectiveDexterity).toBe(3)
    expect(context.characterClass).toBe(2)
    expect(context.level).toBe(30)
  })

  it('입력 라이브 엔트리를 변형하지 않는다', () => {
    const live = makeLive([makeObjectInstance({ equipped: true, slot: 0, armor: 2 })])
    const snapshot = structuredClone(live)
    buildStatContext(live, flagsHex(PPROTE))
    expect(live).toEqual(snapshot)
  })
})
