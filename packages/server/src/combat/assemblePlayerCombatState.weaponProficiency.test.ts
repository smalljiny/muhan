import { describe, it, expect } from 'vitest'
import type { Character, ObjectInstance } from 'shared'
import { assemblePlayerCombatState } from './assemblePlayerCombatState.js'
import { buildStatContext } from './buildStatContext.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'

/**
 * 전투상태 조립의 무기 숙련 — 든 무기 종류의 칸, 맨손의 봉 칸(player.c:1057-1061), 필드 없는 문서의
 * 시작값. 픽스처 직업은 검사(4)이고 나눗수는 20이다.
 */

/** 검사 표의 임계값이라 환산값이 차례로 20·30·40·50·60이다. */
const ACCUMULATED: Character['weaponProficiency'] = [1024, 1440, 1910, 16000, 31214]
const BLUNT_PERCENT = 40

function weaponOf(type: number, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: `w-${type}`,
    type,
    slot: WIELD_SLOT,
    equipped: true,
    ...overrides,
  })
}

function makeLive(
  overrides: Partial<Character>,
  inventory: readonly ObjectInstance[] = [],
): LiveCharacter {
  return { character: makeCharacter(overrides), inventory }
}

describe('assemblePlayerCombatState — 무기 숙련', () => {
  it.each([
    [0, 0, 20],
    [1, 1, 30],
    [2, 2, 40],
    [3, 3, 50],
    [4, 4, 60],
    [6, 4, 60],
    [7, 4, 60],
    [8, 4, 60],
  ])('무기 종류 %i → %i번 칸, 환산값 %i', (type, index, percent) => {
    const live = makeLive({ weaponProficiency: ACCUMULATED }, [weaponOf(type)])

    const state = assemblePlayerCombatState(live, NO_FLAGS)

    expect(state.weapon).toMatchObject({ proficiency: percent, proficiencyIndex: index })
    expect(state.bareHandProficiency).toBe(BLUNT_PERCENT)
    expect(buildStatContext(live, NO_FLAGS).weaponProficiency).toBe(percent)
  })

  it.each([
    ['빈손', []],
    ['미착용 무기만 있음', [weaponOf(0, { equipped: false })]],
  ])('%s이면 weapon은 null이고 봉 숙련을 쓴다', (_label, inventory) => {
    const live = makeLive({ weaponProficiency: ACCUMULATED }, inventory)

    const state = assemblePlayerCombatState(live, NO_FLAGS)

    expect(state.weapon).toBeNull()
    expect(state.bareHandProficiency).toBe(BLUNT_PERCENT)
    expect(buildStatContext(live, NO_FLAGS).weaponProficiency).toBe(BLUNT_PERCENT)
  })

  it('맨손의 봉 숙련이 THAC0를 낮춘다', () => {
    const skilled = assemblePlayerCombatState(
      makeLive({ weaponProficiency: ACCUMULATED }),
      NO_FLAGS,
    )
    const unskilled = assemblePlayerCombatState(makeLive({}), NO_FLAGS)

    expect(skilled.thaco).toBe(unskilled.thaco - 2)
  })

  it('필드 없는 검사가 시작 무기인 도를 들면 숙련 20%이고 THAC0가 1 낮다', () => {
    const starter = assemblePlayerCombatState(makeLive({ weapon: 1 }, [weaponOf(0)]), NO_FLAGS)
    const unchosen = assemblePlayerCombatState(makeLive({}, [weaponOf(0)]), NO_FLAGS)

    expect(starter.weapon?.proficiency).toBe(20)
    expect(starter.bareHandProficiency).toBe(0)
    expect(unchosen.weapon?.proficiency).toBe(0)
    expect(starter.thaco).toBe(unchosen.thaco - 1)
  })

  it('착용 후보가 둘이면 서술자와 스탯 컨텍스트가 같은 첫 무기의 숙련을 쓴다', () => {
    const live = makeLive({ weaponProficiency: ACCUMULATED }, [weaponOf(3), weaponOf(0)])

    expect(assemblePlayerCombatState(live, NO_FLAGS).weapon?.proficiency).toBe(50)
    expect(buildStatContext(live, NO_FLAGS).weaponProficiency).toBe(50)
  })

  it('직업별 환산표를 쓴다 — 권법가의 1024는 6%다', () => {
    const live = makeLive({ class: 2, weapon: 3 }, [weaponOf(2)])

    const state = assemblePlayerCombatState(live, NO_FLAGS)

    expect(state.weapon?.proficiency).toBe(6)
    expect(state.bareHandProficiency).toBe(6)
  })
})
