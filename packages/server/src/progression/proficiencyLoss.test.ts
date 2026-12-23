import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { approve, goldenFixtureSchema, type Character } from 'shared'
import { intInRangeArb } from 'shared/property/arbitraries.testutil'
import { weaponProficiencyOf, type WeaponProficiency } from '../combat/weaponProficiency.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { lowerProficiency, lowerProficiencyOnDeath } from './proficiencyLoss.js'

/** 숙련 하향 순수 함수 — command10.c:324-372 `lower_prof`, creature.c:415-454 사망 블록. */

type Realms = Character['realm']

interface GoldenInput {
  rule: 'lower' | 'death'
  values: [...WeaponProficiency, ...Realms]
  amount: number
}

const cellsOf = (character: Character): number[] => [
  ...weaponProficiencyOf(character),
  ...character.realm,
]

describe('골든 proficiencyLoss.json', () => {
  it('모든 사례와 같다', () => {
    // 기대값은 proficiencyLossFixture.ts가 원본을 따로 옮겨 적은 결과다.
    const url = new URL('../../../shared/src/oracle/fixtures/proficiencyLoss.json', import.meta.url)
    const fixture = goldenFixtureSchema.parse(JSON.parse(readFileSync(url, 'utf8')))
    const sut = (input: unknown): unknown => {
      const { rule, values, amount } = input as GoldenInput
      const [sharp, thrust, blunt, pole, missile, ...realm] = values
      const weaponProficiency: WeaponProficiency = [sharp, thrust, blunt, pole, missile]
      const result =
        rule === 'lower'
          ? lowerProficiency(makeCharacter({ weaponProficiency, realm }), amount)
          : lowerProficiencyOnDeath(makeCharacter({ weaponProficiency, realm, experience: amount }))
      return cellsOf(result)
    }

    expect(fixture.cases).toHaveLength(20)
    expect(() => approve(fixture as Parameters<typeof approve>[0], sut)).not.toThrow()
  })
})

describe('lowerProficiency', () => {
  it('잃은 경험치가 0이면 최대 무기 칸이 1024보다 작아도 같은 참조다', () => {
    const character = makeCharacter({ weaponProficiency: [10, 0, 0, 0, 0] })

    expect(lowerProficiency(character, 0)).toBe(character)
  })

  it('아홉 칸이 그대로면 같은 참조이고 weaponProficiency가 생기지 않는다', () => {
    const character = makeCharacter({ weapon: 1, realm: [0, 0, 0, 0] })

    const result = lowerProficiency(character, 9)

    expect(result).toBe(character)
    expect(result).not.toHaveProperty('weaponProficiency')
  })

  it('필드 없는 문서는 고른 무기 칸 1024에서 줄이고, 줄어든 최대 칸을 다시 1024로 올린다', () => {
    const character = makeCharacter({ weapon: 3, realm: [5000, 0, 0, 0] })

    const result = lowerProficiency(character, 10)

    // 봉은 1024 − trunc(10/7)=1023에서 1024로 돌아오고, 남은 9는 땅에서 trunc(9/4)=2만 뺀다.
    // 줄일 양 7이 남아 반복이 끝난다.
    expect(result.weaponProficiency).toEqual([0, 0, 1024, 0, 0])
    expect(result.realm).toEqual([4998, 0, 0, 0])
  })

  it('숙련과 영역만 바꾼 새 문서를 돌려주고 입력을 바꾸지 않는다', () => {
    const character = makeCharacter({
      weaponProficiency: [100000, 1000, 0, 0, 0],
      realm: [500, 0, 0, 20000],
    })
    const before = structuredClone(character)

    const result = lowerProficiency(character, 60)

    expect(result).toEqual({
      ...before,
      weaponProficiency: [99994, 994, 0, 0, 0],
      realm: [488, 0, 0, 19964],
    })
    expect(character).toEqual(before)
  })
})

describe('lowerProficiencyOnDeath', () => {
  it('줄일 양이 없고 최대 무기 칸이 1024 이상이면 같은 참조다', () => {
    const character = makeCharacter({ weapon: 1, realm: [0, 0, 0, 0], experience: 0 })

    const result = lowerProficiencyOnDeath(character)

    expect(result).toBe(character)
    expect(result).not.toHaveProperty('weaponProficiency')
  })

  it('무기 칸이 모두 0인 문서는 도를 1024로 올린다', () => {
    const character = makeCharacter({ weapon: 0, realm: [0, 0, 0, 0], experience: 0 })

    expect(lowerProficiencyOnDeath(character).weaponProficiency).toEqual([1024, 0, 0, 0, 0])
  })
})

describe('불변식', () => {
  // 하한 1024 부근과 큰 값을 고르게 밟도록 크기가 다른 범위를 섞는다.
  const amountArb = fc.oneof(
    intInRangeArb(0, 20),
    intInRangeArb(0, 3_000),
    intInRangeArb(0, 5_000_000),
    intInRangeArb(0, 600_000_000),
  )
  const characterArb = fc
    .record({
      weaponProficiency: fc.option(
        fc.tuple(amountArb, amountArb, amountArb, amountArb, amountArb),
        { nil: undefined },
      ),
      realm: fc.tuple(amountArb, amountArb, amountArb, amountArb),
      weapon: intInRangeArb(0, 5),
      experience: amountArb,
    })
    .map(({ weaponProficiency, ...rest }) =>
      makeCharacter({ ...rest, ...(weaponProficiency === undefined ? {} : { weaponProficiency }) }),
    )

  /** 0 이상 정수, 무기 하한, 늘지 않음, 입력 불변을 한 번에 확인한다. */
  function expectInvariants(character: Character, run: (c: Character) => Character): void {
    const before = structuredClone(character)
    const result = run(character)
    const cells = cellsOf(result)
    const original = cellsOf(before)
    const bestWeapon = Math.max(...weaponProficiencyOf(result))

    expect(character).toEqual(before)
    expect(cells.every((value) => Number.isInteger(value) && value >= 0)).toBe(true)
    expect(bestWeapon).toBeGreaterThanOrEqual(1024)

    const grown = cells.flatMap((value, i) => (value > (original[i] ?? 0) ? [i] : []))
    // 늘어난 칸은 1024로 올린 무기 칸 하나뿐이다.
    expect(grown.length).toBeLessThanOrEqual(1)
    expect(grown.every((i) => i < 5 && cells[i] === 1024)).toBe(true)
  }

  it('사망은 모든 문서에서 지킨다', () => {
    fc.assert(fc.property(characterArb, (c) => expectInvariants(c, lowerProficiencyOnDeath)))
  })

  it('경험치를 잃은 도망·백치술은 모든 문서에서 지킨다', () => {
    fc.assert(
      fc.property(characterArb, amountArb, (c, lost) =>
        expectInvariants(c, (character) => lowerProficiency(character, lost + 1)),
      ),
    )
  })
})
