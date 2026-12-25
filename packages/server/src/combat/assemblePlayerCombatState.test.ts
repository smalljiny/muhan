import { describe, it, expect } from 'vitest'
import { computeAc, computeThaco, type EffectiveStatContext, type ObjectInstance } from 'shared'
import { assemblePlayerCombatState, toCarry } from './assemblePlayerCombatState.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { PPROTE, PBLESS, F_ISSET } from '../world/hexFlags.js'
import { HELD, WIELD_SLOT } from '../items/taxonomy.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import {
  makeCharacter,
  SEED_STRENGTH as STRENGTH,
  SEED_DEXTERITY as DEXTERITY,
} from '../world/characterFixtures.testutil.js'

/**
 * LiveCharacter → PlayerCombatState 조립기 테스트.
 *
 * 이 조립기는 산술을 담당하지 않는다 — armor/thaco는 toPlayerCombatState 경유의 stats-core
 * 결과와 정확히 같아야 하고, 장비 기여는 projectEquipStats 결과와 같아야 한다. 그래서 기대값을
 * 손으로 적은 숫자가 아니라 같은 입력으로 호출한 stats-core 결과로 표현한다.
 */

function makeLive(
  inventory: readonly ObjectInstance[],
  character = makeCharacter(),
): LiveCharacter {
  return { character, inventory }
}

/** 기대 EffectiveStatContext — 조립기가 만들어야 할 컨텍스트를 테스트가 독립적으로 재현한다. */
function expectedContext(overrides: Partial<EffectiveStatContext> = {}): EffectiveStatContext {
  return {
    effectiveStrength: STRENGTH,
    effectiveDexterity: DEXTERITY,
    equipArmor: 0,
    protection: false,
    characterClass: 4,
    level: 7,
    weaponAdjustment: 0,
    weaponProficiency: 0,
    ...overrides,
  }
}

/**
 * 무기 속성(objnum 200) — WIELD 슬롯 착용 시 weapon으로 해석돼야 한다. 인스턴스가 스탯을 직접 싣는다
 * (자기기술 v2 — 템플릿 인덱스 없이 `projectStats`로 페어링된다).
 */
const WEAPON_FLAGS = flagsHex(3)
const WEAPON_STATS = {
  objnum: 200,
  name: '장검',
  type: 0,
  ndice: 2,
  sdice: 6,
  pdice: 3,
  adjustment: 4,
  armor: 1,
  flags: WEAPON_FLAGS,
} as const

/**
 * 두 번째 무기 속성(objnum 201) — 첫 무기와 adjustment가 뚜렷이 달라, 명중 보정과 피해 서술자가
 * 서로 다른 무기를 가리키면 단언이 반드시 깨진다.
 */
const SECOND_WEAPON_STATS = {
  objnum: 201,
  name: '단검',
  type: 0,
  ndice: 1,
  sdice: 4,
  pdice: 0,
  adjustment: 50,
  armor: 0,
} as const

/** 방어구 속성(objnum 300) — equipArmor에만 기여한다. */
const ARMOR_STATS = { objnum: 300, name: '갑옷', armor: 5 } as const

function wieldedWeapon(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-weapon',
    ...WEAPON_STATS,
    slot: WIELD_SLOT,
    equipped: true,
    ...overrides,
  })
}

function wornArmor(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-armor',
    ...ARMOR_STATS,
    slot: 0,
    equipped: true,
    ...overrides,
  })
}

describe('assemblePlayerCombatState', () => {
  describe('무기 해석', () => {
    it('WIELD 착용이면 weapon 6필드가 인스턴스 속성 값(+proficiency 0)과 일치한다', () => {
      const state = assemblePlayerCombatState(makeLive([wieldedWeapon()]), NO_FLAGS)
      expect(state.weapon).toEqual({
        ndice: 2,
        sdice: 6,
        pdice: 3,
        adjustment: 4,
        proficiency: 0,
        proficiencyIndex: 0,
        flags: WEAPON_FLAGS,
      })
    })

    // weapon이 null로 떨어지는 갈래를 표로 묶는다 — 케이스를 더할 때 블록을 복사하지 않게 하고,
    // 무기가 스탯에도 기여하면 안 되는 갈래(스탯 열이 true인 행)를 비대칭이 아니라 열로 드러낸다.
    it.each([
      ['WIELD 미착용(방어구만)', () => [wornArmor()], false],
      ['빈 인벤', () => [], false],
      ['WIELD가 아닌 슬롯(HELD)에 착용', () => [wieldedWeapon({ slot: HELD - 1 })], false],
      ['equipped=false인 WIELD 슬롯', () => [wieldedWeapon({ equipped: false })], true],
    ])('%s이면 weapon이 null이다(맨손 분기)', (_label, makeInventory, assertNoStatContribution) => {
      const state = assemblePlayerCombatState(makeLive(makeInventory()), NO_FLAGS)
      expect(state.weapon).toBeNull()
      if (assertNoStatContribution) {
        // 무기 인스턴스가 인벤에 있으나 집계되지 않아야 하는 갈래 — armor(무기 armor 미반영)와
        // thaco(weaponAdjustment=0)가 무기 없는 컨텍스트 결과와 같아야 한다.
        expect(state.armor).toBe(computeAc(expectedContext()))
        expect(state.thaco).toBe(computeThaco(expectedContext()))
      }
    })

    // weaponAdjustment(명중)와 weapon(피해)이 **같은 아이템**에서 와야 한다. 두 산출물이 서로 다른
    // 모듈에서 만들어지므로, 후보가 여럿일 때 선택이 갈리면 명중은 A 무기로 피해는 B 무기로 계산된다.
    // 두 모듈 각자는 자기 안에서 일관되므로 이 케이스가 없으면 갈라짐이 드러나지 않는다.
    it('WIELD 착용 후보가 둘이면 명중 보정과 피해 서술자가 같은 무기(입력 순서 첫 매치)에서 온다', () => {
      // 단검(adjustment 50)을 앞에, 장검(adjustment 4)을 뒤에 둔다. 두 산출물이 갈리면
      // weapon은 한쪽을, thaco는 다른 쪽 adjustment를 반영해 아래 두 단언 중 하나가 깨진다.
      const dagger = wieldedWeapon({ _id: 'obj-dagger', ...SECOND_WEAPON_STATS })
      const sword = wieldedWeapon({ _id: 'obj-sword', ...WEAPON_STATS })
      const state = assemblePlayerCombatState(makeLive([dagger, sword]), NO_FLAGS)

      expect(state.weapon?.adjustment).toBe(50)
      expect(state.thaco).toBe(computeThaco(expectedContext({ weaponAdjustment: 50 })))
    })
  })

  describe('자기기술 인스턴스 페어링', () => {
    /** 템플릿 번호가 없는 v2 인스턴스(바닥에서 주운 아이템 형태). */
    function withoutObjnum(instance: ObjectInstance): ObjectInstance {
      const { objnum: _omit, ...rest } = instance
      return rest
    }

    it('objnum 없는 착용 무기·방어구가 페어링되어 AC·무기 주사위에 반영된다', () => {
      const live = makeLive([withoutObjnum(wieldedWeapon()), withoutObjnum(wornArmor())])

      const state = assemblePlayerCombatState(live, NO_FLAGS)

      expect(state.weapon).toEqual({
        ndice: 2,
        sdice: 6,
        pdice: 3,
        adjustment: 4,
        proficiency: 0,
        proficiencyIndex: 0,
        flags: WEAPON_FLAGS,
      })
      expect(state.armor).toBe(computeAc(expectedContext({ equipArmor: 6 })))
      expect(state.thaco).toBe(
        computeThaco(expectedContext({ equipArmor: 6, weaponAdjustment: 4 })),
      )
    })

    it('템플릿 인덱스에 없을 objnum이어도 인스턴스 속성으로 집계된다(미해석 제외 없음)', () => {
      const state = assemblePlayerCombatState(
        makeLive([wieldedWeapon({ objnum: 999_999 })]),
        NO_FLAGS,
      )

      expect(state.weapon?.ndice).toBe(2)
    })
  })

  describe('EffectiveStatContext 조립', () => {
    it('effectiveStrength·dexterity를 stats 튜플(0·1)에서 취한다', () => {
      const state = assemblePlayerCombatState(makeLive([]), NO_FLAGS)
      expect(state.effectiveStrength).toBe(STRENGTH)
      expect(state.dexterity).toBe(DEXTERITY)
    })

    it('armor를 착용 장비 armor 합이 반영된 computeAc 결과로 파생한다', () => {
      const live = makeLive([wieldedWeapon(), wornArmor()])
      const state = assemblePlayerCombatState(live, NO_FLAGS)
      expect(state.armor).toBe(computeAc(expectedContext({ equipArmor: 6 })))
    })

    it('thaco를 WIELD 무기 adjustment가 반영된 computeThaco 결과로 파생한다', () => {
      const live = makeLive([wieldedWeapon(), wornArmor()])
      const state = assemblePlayerCombatState(live, NO_FLAGS)
      expect(state.thaco).toBe(
        computeThaco(expectedContext({ equipArmor: 6, weaponAdjustment: 4 })),
      )
    })

    it('protection이 F_ISSET(flags, PPROTE)와 일치한다(세팅 시 AC가 protection=true 결과)', () => {
      const flags = flagsHex(PPROTE)
      expect(F_ISSET(flags, PPROTE)).toBe(true)
      const state = assemblePlayerCombatState(makeLive([]), flags)
      expect(state.armor).toBe(computeAc(expectedContext({ protection: true })))
    })

    it('PPROTE가 없는 flags면 protection=false 결과를 쓴다', () => {
      const flags = flagsHex(PBLESS)
      expect(F_ISSET(flags, PPROTE)).toBe(false)
      const state = assemblePlayerCombatState(makeLive([]), flags)
      expect(state.armor).toBe(computeAc(expectedContext({ protection: false })))
    })

    it('class·level을 캐릭터에서 취한다', () => {
      const character = makeCharacter({ class: 2, level: 11 })
      const state = assemblePlayerCombatState(makeLive([], character), NO_FLAGS)
      expect(state.class).toBe(2)
      expect(state.level).toBe(11)
      expect(state.thaco).toBe(computeThaco(expectedContext({ characterClass: 2, level: 11 })))
    })

    it('주입 flags를 그대로 싣는다', () => {
      const flags = flagsHex(PPROTE)
      const state = assemblePlayerCombatState(makeLive([]), flags)
      expect(state.flags).toBe(flags)
    })
  })

  describe('carry override', () => {
    it('carry 미지정이면 캐릭터 HP/MP와 nextAttackAt 0을 쓴다', () => {
      const state = assemblePlayerCombatState(makeLive([]), NO_FLAGS)
      expect(state.hpCurrent).toBe(42)
      expect(state.mpCurrent).toBe(15)
      expect(state.nextAttackAt).toBe(0)
    })

    it('carry 미지정이면 재시전 대기시간 nextCastAt은 0이다', () => {
      const state = assemblePlayerCombatState(makeLive([]), NO_FLAGS)
      expect(state.nextCastAt).toBe(0)
    })

    it('carry가 있으면 등록 상태의 nextCastAt을 이어받는다 — toCarry가 함께 싣는다', () => {
      const live = makeLive([])
      const registered = { ...assemblePlayerCombatState(live, NO_FLAGS), nextCastAt: 2468 }

      const state = assemblePlayerCombatState(live, NO_FLAGS, toCarry(registered))

      expect(state.nextCastAt).toBe(2468)
    })

    it('carry 미지정(최초 조립)이면 매혹 목록 charmList는 빈 배열이다', () => {
      const state = assemblePlayerCombatState(makeLive([]), NO_FLAGS)
      expect(state.charmList).toEqual([])
    })

    it('carry가 있으면 등록 상태의 charmList를 재조립 뒤 그대로 이어받는다 — toCarry가 함께 싣는다', () => {
      const live = makeLive([])
      const registered = {
        ...assemblePlayerCombatState(live, NO_FLAGS),
        charmList: ['고블린', '오크'],
      }

      const state = assemblePlayerCombatState(live, NO_FLAGS, toCarry(registered))

      expect(state.charmList).toEqual(['고블린', '오크'])
    })

    it('carry 미지정(최초 조립)이면 플레이어 매혹 charmedPlayers는 빈 배열, charmedUntil은 0이다', () => {
      const state = assemblePlayerCombatState(makeLive([]), NO_FLAGS)
      expect(state.charmedPlayers).toEqual([])
      expect(state.charmedUntil).toBe(0)
    })

    it('carry가 있으면 등록 상태의 charmedPlayers·charmedUntil을 이어받는다 — toCarry가 함께 싣는다', () => {
      const live = makeLive([])
      const registered = {
        ...assemblePlayerCombatState(live, NO_FLAGS),
        charmedPlayers: ['char-x', 'char-y'],
        charmedUntil: 4321,
      }

      const state = assemblePlayerCombatState(live, NO_FLAGS, toCarry(registered))

      expect(state.charmedPlayers).toEqual(['char-x', 'char-y'])
      expect(state.charmedUntil).toBe(4321)
    })

    it('carry를 주면 carry 7필드(hpCurrent·mpCurrent·nextAttackAt·nextCastAt·charmList·charmedPlayers·charmedUntil)만 덮어쓴다', () => {
      const live = makeLive([wieldedWeapon(), wornArmor()])
      const baseline = assemblePlayerCombatState(live, NO_FLAGS)
      const state = assemblePlayerCombatState(live, NO_FLAGS, {
        hpCurrent: 7,
        mpCurrent: 3,
        nextAttackAt: 1234,
        nextCastAt: 5678,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      })

      expect(state.hpCurrent).toBe(7)
      expect(state.mpCurrent).toBe(3)
      expect(state.nextAttackAt).toBe(1234)
      expect(state.nextCastAt).toBe(5678)

      // 나머지는 재조립 값을 유지한다.
      expect(state.level).toBe(baseline.level)
      expect(state.armor).toBe(baseline.armor)
      expect(state.thaco).toBe(baseline.thaco)
      expect(state.weapon).toEqual(baseline.weapon)
      expect(state.characterId).toBe(baseline.characterId)
      expect(state.alignment).toBe(baseline.alignment)
    })

    it('입력을 변형하지 않는다 — live·inventory·carry가 조립 전후로 같다', () => {
      const carry = {
        hpCurrent: 7,
        mpCurrent: 3,
        nextAttackAt: 1234,
        nextCastAt: 5678,
        charmList: ['고블린'],
        charmedPlayers: ['char-x'],
        charmedUntil: 99,
      }
      const live = makeLive([wieldedWeapon(), wornArmor()])
      // 조립 전 깊은 사본 — 조립기가 인벤 배열이나 그 원소를 건드리면 아래 대조가 깨진다.
      const liveBefore = structuredClone(live)
      const carryBefore = structuredClone(carry)

      assemblePlayerCombatState(live, NO_FLAGS, carry)

      expect(live).toEqual(liveBefore)
      expect(carry).toEqual(carryBefore)
    })
  })
})
