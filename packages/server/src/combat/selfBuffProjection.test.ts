import { describe, it, expect } from 'vitest'
import { computeAc, computeThaco, maxWeight, type Character, type ObjectInstance } from 'shared'
import { buildStatContext } from './buildStatContext.js'
import { toPlayerCombatState } from './playerState.js'
import { carryState } from '../items/carryState.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { PHASTE, PPRAYD, PPOWER, PSLAYE, PMEDIT } from '../world/hexFlags.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'

/**
 * 자기 강화 기술 비트 → 전투 조립 능력치 투영(class-self-buff-skills D3·D5·D13, §3.4 flags 행).
 *
 * 같은 캐릭터·장비로 flags만 바꿔 비교한다. 가산 값(+15·+3·+3·+5·−3)은 규칙 표에서 파생하지 않고
 * 원본 command9.c 값을 리터럴로 적는다.
 */

// 오라클 능력치 튜플 순서: strength0·dexterity1·constitution2·intelligence3·piety4.
// 민첩 18(bonus 2) → 33(bonus 5), 힘 16(bonus 1) → 19(bonus 2)라 AC·THAC0가 달라진다.
const BASE_STATS: Character['stats'] = [16, 18, 12, 10, 14]

function makeLive(
  character: Character = makeCharacter({ stats: BASE_STATS }),
  inventory: readonly ObjectInstance[] = [],
): LiveCharacter {
  return { character, inventory }
}

function stateOf(live: LiveCharacter, flags: string) {
  return toPlayerCombatState(live.character, buildStatContext(live, flags), null, flags)
}

describe('PHASTE — 민첩 +15', () => {
  const live = makeLive()
  const flags = flagsHex(PHASTE)

  it('buildStatContext의 effectiveDexterity가 base + 15다', () => {
    expect(buildStatContext(live, flags).effectiveDexterity).toBe(18 + 15)
  })

  it('armor가 유효 민첩 컨텍스트의 computeAc이고 base 컨텍스트 값과 다르다', () => {
    const baseContext = buildStatContext(live, '')
    const hasteContext = { ...baseContext, effectiveDexterity: 18 + 15 }
    const state = stateOf(live, flags)
    expect(state.armor).toBe(computeAc(hasteContext))
    expect(state.armor).not.toBe(computeAc(baseContext))
  })

  it('state.dexterity가 base + 15다', () => {
    expect(stateOf(live, flags).dexterity).toBe(18 + 15)
  })
})

describe('PPOWER — 힘 +3', () => {
  const live = makeLive()
  const flags = flagsHex(PPOWER)

  it('effectiveStrength가 base + 3이다(컨텍스트·전투상태)', () => {
    expect(buildStatContext(live, flags).effectiveStrength).toBe(16 + 3)
    expect(stateOf(live, flags).effectiveStrength).toBe(16 + 3)
  })

  it('thaco가 유효 힘 컨텍스트의 computeThaco이고 base 값과 다르다', () => {
    const baseContext = buildStatContext(live, '')
    const powerContext = { ...baseContext, effectiveStrength: 16 + 3 }
    const state = stateOf(live, flags)
    expect(state.thaco).toBe(computeThaco(powerContext))
    expect(state.thaco).not.toBe(computeThaco(baseContext))
  })

  it('carryState의 최대 소지 무게가 유효 힘의 maxWeight다', () => {
    const baseContext = buildStatContext(live, '')
    const { context } = carryState(live, flags)
    expect(maxWeight(context)).toBe(maxWeight({ ...baseContext, effectiveStrength: 16 + 3 }))
    expect(maxWeight(context)).not.toBe(maxWeight(baseContext))
  })
})

describe('PMEDIT·PPRAYD — 지식 +3·신앙심 +5', () => {
  const live = makeLive()

  it('PMEDIT이면 effectiveIntelligence가 base + 3이다', () => {
    expect(stateOf(live, flagsHex(PMEDIT)).effectiveIntelligence).toBe(10 + 3)
  })

  it('PPRAYD이면 piety가 base + 5다', () => {
    expect(stateOf(live, flagsHex(PPRAYD)).piety).toBe(14 + 5)
  })
})

describe('PSLAYE — THAC0 −3(클램프 뒤, D5)', () => {
  it('state.thaco가 computeThaco(ctx) − 3이다', () => {
    const live = makeLive()
    const flags = flagsHex(PSLAYE)
    expect(stateOf(live, flags).thaco).toBe(computeThaco(buildStatContext(live, flags)) - 3)
  })

  it('computeThaco가 하한 클램프에 걸려도 클램프 값 − 3이다(원본 c9:357)', () => {
    // 전사 레벨 80 + 명중 보정 30 무기 → 클램프 전 THAC0가 음수라 0으로 클램프된다.
    const weapon = makeObjectInstance({
      _id: 'w',
      type: 0,
      adjustment: 30,
      slot: WIELD_SLOT,
      equipped: true,
    })
    const live = makeLive(makeCharacter({ stats: BASE_STATS, class: 4, level: 80 }), [weapon])
    const flags = flagsHex(PSLAYE)
    expect(computeThaco(buildStatContext(live, flags))).toBe(0)
    expect(stateOf(live, flags).thaco).toBe(-3)
  })

  it('능력치는 바꾸지 않는다', () => {
    const live = makeLive()
    const state = stateOf(live, flagsHex(PSLAYE))
    expect([
      state.effectiveStrength,
      state.dexterity,
      state.effectiveIntelligence,
      state.piety,
    ]).toEqual([16, 18, 10, 14])
  })
})

describe("flags ''(활성 없음) — 지금 구현과 같다", () => {
  it('buildStatContext가 base 값 컨텍스트와 같다', () => {
    expect(buildStatContext(makeLive(), '')).toEqual({
      effectiveStrength: 16,
      effectiveDexterity: 18,
      equipArmor: 0,
      protection: false,
      characterClass: 4,
      level: 7,
      weaponAdjustment: 0,
      weaponProficiency: 0,
    })
  })

  it('toPlayerCombatState의 모든 필드가 base 값으로 만든 기대 객체와 같다', () => {
    const live = makeLive()
    const context = buildStatContext(live, '')
    const { character } = live
    expect(toPlayerCombatState(character, context, null, '')).toEqual({
      characterId: character._id,
      hpCurrent: character.hpCurrent,
      mpCurrent: character.mpCurrent,
      level: 7,
      class: 4,
      effectiveStrength: 16,
      effectiveIntelligence: 10,
      piety: 14,
      armor: computeAc(context),
      thaco: computeThaco(context),
      dexterity: 18,
      spells: character.spells,
      realm: character.realm,
      flags: '',
      alignment: character.alignment,
      weapon: null,
      nextAttackAt: 0,
      nextCastAt: 0,
      charmList: [],
      charmedPlayers: [],
      charmedUntil: 0,
    })
  })
})
