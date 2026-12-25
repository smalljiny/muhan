import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { approve, goldenFixtureSchema } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import {
  ASSASSIN,
  BARBARIAN,
  CARETAKER,
  CLERIC,
  DM,
  FIGHTER,
  INVINCIBLE,
  MAGE,
  PALADIN,
  RANGER,
  SUB_DM,
  THIEF,
} from './constants.js'
import {
  addProficiencyShare,
  growWeaponProficiency,
  profic,
  weaponIndexOf,
  weaponProficiencyOf,
} from './weaponProficiency.js'

/** 무기 숙련 순수 모듈 — player.c:1120-1194 환산, 시작값(스펙 §3.2), 증가. */

const MAX = Number.MAX_SAFE_INTEGER

describe('profic', () => {
  it.each([
    ['검사', FIGHTER, 20],
    ['무적', INVINCIBLE, 20],
    ['초인', CARETAKER, 20],
    ['부운영자', SUB_DM, 20],
    ['운영자', DM, 20],
    ['권법가', BARBARIAN, 6],
    ['도둑', THIEF, 4],
    ['포졸', RANGER, 4],
    ['불제자', CLERIC, 3],
    ['무사', PALADIN, 3],
    ['자객', ASSASSIN, 3],
    ['도술사', MAGE, 1],
  ])('%s의 시작값 1024를 원본 표로 환산한다', (_label, cls, expected) => {
    expect(profic(cls, 1024)).toBe(expected)
  })

  it.each([
    ['불제자', CLERIC],
    ['무사', PALADIN],
    ['자객', ASSASSIN],
  ])('%s의 임계 5076·3939232는 원본 값 그대로다', (_label, cls) => {
    expect(profic(cls, 5075)).toBe(29)
    expect(profic(cls, 5076)).toBe(30)
    expect(profic(cls, 3939231)).toBe(99)
    expect(profic(cls, 3939232)).toBe(100)
  })

  it('5억 이상은 110이다', () => {
    expect(profic(FIGHTER, 499999999)).toBe(109)
    expect(profic(FIGHTER, 500000000)).toBe(110)
    expect(profic(FIGHTER, MAX)).toBe(110)
  })

  it('체크인된 골든 profic.json의 모든 사례와 같다', () => {
    // 기대값은 proficFixture.ts가 player.c를 따로 옮겨 적은 결과다. 두 사본이 어긋나면 approve가 던진다.
    const url = new URL('../../../shared/src/oracle/fixtures/profic.json', import.meta.url)
    const fixture = goldenFixtureSchema.parse(JSON.parse(readFileSync(url, 'utf8')))
    const sut = (input: unknown): unknown => {
      const c = input as { class: number; value: number }
      return profic(c.class, c.value)
    }

    expect(fixture.cases).toHaveLength(12 * 24)
    expect(() => approve(fixture as Parameters<typeof approve>[0], sut)).not.toThrow()
  })
})

describe('weaponProficiencyOf', () => {
  it('필드가 있으면 weapon과 무관하게 그 값을 돌려준다', () => {
    const character = makeCharacter({ weapon: 1, weaponProficiency: [0, 5, 6, 7, 8] })

    expect(weaponProficiencyOf(character)).toEqual([0, 5, 6, 7, 8])
  })

  it.each([
    [1, [1024, 0, 0, 0, 0]],
    [2, [0, 1024, 0, 0, 0]],
    [3, [0, 0, 1024, 0, 0]],
    [4, [0, 0, 0, 1024, 0]],
    [5, [0, 0, 0, 0, 1024]],
  ])('필드가 없고 weapon이 %i이면 그 칸만 1024다', (weapon, expected) => {
    expect(weaponProficiencyOf(makeCharacter({ weapon }))).toEqual(expected)
  })

  it.each([[undefined], [0], [6]])('필드가 없고 weapon이 %s이면 모두 0이다', (weapon) => {
    expect(weaponProficiencyOf(makeCharacter({ weapon }))).toEqual([0, 0, 0, 0, 0])
  })
})

describe('weaponIndexOf', () => {
  it.each([
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 4],
    [5, 4],
    [8, 4],
  ])('무기 종류 %i → %i번 칸', (type, expected) => {
    expect(weaponIndexOf(type)).toBe(expected)
  })
})

describe('growWeaponProficiency', () => {
  it.each([
    [0, [11, 2, 3, 4, 5]],
    [1, [1, 12, 3, 4, 5]],
    [2, [1, 2, 13, 4, 5]],
    [3, [1, 2, 3, 14, 5]],
    [4, [1, 2, 3, 4, 15]],
  ] as const)('%i번 칸에만 더한 새 문서를 돌려준다', (index, expected) => {
    const character = makeCharacter({ weaponProficiency: [1, 2, 3, 4, 5] })

    const grown = growWeaponProficiency(character, index, 10)

    expect(grown).toEqual({ ...character, weaponProficiency: expected })
  })

  it('필드가 없으면 시작값에 더한 다섯 칸을 모두 쓴다', () => {
    const grown = growWeaponProficiency(makeCharacter({ weapon: 1 }), 2, 7)

    expect(grown.weaponProficiency).toEqual([1024, 0, 7, 0, 0])
  })

  it('입력 문서와 배열을 바꾸지 않는다', () => {
    const character = makeCharacter({ weaponProficiency: [1, 2, 3, 4, 5] })
    const before = structuredClone(character)

    const grown = growWeaponProficiency(character, 0, 10)

    expect(character).toEqual(before)
    expect(grown.weaponProficiency).not.toBe(character.weaponProficiency)
  })

  it('양이 0이면 같은 참조를 돌려주고 필드를 만들지 않는다', () => {
    const character = makeCharacter({ weapon: 1 })

    expect(growWeaponProficiency(character, 0, 0)).toBe(character)
    expect('weaponProficiency' in character).toBe(false)
  })

  it('안전한 정수 상한에서 멈춘다', () => {
    const character = makeCharacter({ weaponProficiency: [MAX - 1, 0, 0, 0, 0] })

    expect(growWeaponProficiency(character, 0, 10).weaponProficiency).toEqual([MAX, 0, 0, 0, 0])
  })
})

describe('addProficiencyShare', () => {
  it('다섯 칸에 같은 몫을 더한 새 튜플을 돌려주고 입력을 바꾸지 않는다', () => {
    const character = makeCharacter({ weaponProficiency: [1, 2, 3, 4, 5] })

    const next = addProficiencyShare(character, 13)

    expect(next).toEqual([14, 15, 16, 17, 18])
    expect(character.weaponProficiency).toEqual([1, 2, 3, 4, 5])
  })

  it('필드가 없으면 시작값에 더한다', () => {
    expect(addProficiencyShare(makeCharacter({ weapon: 3 }), 13)).toEqual([13, 13, 1037, 13, 13])
  })

  it('안전한 정수 상한에서 멈춘다', () => {
    const character = makeCharacter({ weaponProficiency: [MAX, MAX - 1, 0, 0, 0] })

    expect(addProficiencyShare(character, 2)).toEqual([MAX, MAX, 2, 2, 2])
  })
})
