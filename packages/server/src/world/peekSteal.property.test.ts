import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { ONEWEV } from '../items/flags.js'
import { MUNSTL, OHIDDN, OINVIS, OSCENE, PDINVI } from './hexFlags.js'
import {
  PEEK_STEAL_CLASS,
  listPeekItems,
  peekChance,
  peekNoticeChance,
  stealChance,
} from './peekSteal.js'
import { flagsHex, makeItem } from './roomFixtures.testutil.js'

/**
 * 엿봐·훔쳐 확률·목록 property(기준 문서 엿봐·훔쳐 검증, command4.c:1001-1009·command6.c:828-850·object.c:174-200).
 *
 * - `peekChance` ∈ [0, 100], `peekNoticeChance` ≤ 90
 * - `stealChance`는 DM 행위자(대상 DM 아님·최상위 ONEWEV 아님)면 100, 그 밖에는 ≤ 65
 * - 비DM 행위자는 물건(최상위·내용물 한 단계)이 임무·ONEWEV이거나 대상이 MUNSTL·DM이면 0
 * - `listPeekItems` 결과는 입력 이름 순서의 부분열이고 입력 배열·원소를 바꾸지 않는다
 */

const { DM } = PEEK_STEAL_CLASS

const classArb = fc.integer({ min: 0, max: 12 })
const levelArb = fc.integer({ min: 1, max: 127 })

const leafArb = fc.record({
  questnum: fc.integer({ min: -2, max: 3 }),
  flags: fc.boolean().map((b) => (b ? flagsHex(ONEWEV) : flagsHex())),
})

const stealInputArb = fc.record({
  actorClass: classArb,
  actorLevel: levelArb,
  dexBonus: fc.integer({ min: -4, max: 4 }),
  victimClass: classArb,
  victimLevel: levelArb,
  victimFlags: fc.boolean().map((b) => (b ? flagsHex(MUNSTL) : flagsHex())),
  item: fc.record({
    questnum: fc.integer({ min: -2, max: 3 }),
    flags: fc.boolean().map((b) => (b ? flagsHex(ONEWEV) : flagsHex())),
    contains: fc.array(leafArb, { maxLength: 3 }),
  }),
})

type StealInput = typeof stealInputArb extends fc.Arbitrary<infer T> ? T : never

const isBound = (flags: string): boolean => flags === flagsHex(ONEWEV)

/** 비DM 행위자가 늘 0을 받아야 하는 조건. */
function blockedForNonDm(input: StealInput): boolean {
  const { item } = input
  return (
    item.questnum > 0 ||
    isBound(item.flags) ||
    input.victimFlags === flagsHex(MUNSTL) ||
    input.victimClass === DM ||
    item.contains.some((leaf) => leaf.questnum > 0 || isBound(leaf.flags))
  )
}

describe('peekChance·peekNoticeChance 범위', () => {
  it('peekChance ∈ [0, 100]', () => {
    fc.assert(
      fc.property(classArb, levelArb, levelArb, (cls, level, targetLevel) => {
        const chance = peekChance({ class: cls, level, targetLevel })
        expect(chance).toBeGreaterThanOrEqual(0)
        expect(chance).toBeLessThanOrEqual(100)
      }),
    )
  })

  it('peekNoticeChance ≤ 90', () => {
    fc.assert(
      fc.property(levelArb, (level) => {
        expect(peekNoticeChance(level)).toBeLessThanOrEqual(90)
      }),
    )
  })
})

describe('stealChance 상한·0 조건', () => {
  it('DM 행위자는 대상 DM·최상위 ONEWEV가 아니면 100', () => {
    fc.assert(
      fc.property(stealInputArb, (raw) => {
        const input = { ...raw, actorClass: DM }
        const expected = input.victimClass === DM || isBound(input.item.flags) ? 0 : 100
        expect(stealChance(input)).toBe(expected)
      }),
    )
  })

  it('비DM 행위자는 ≤ 65이고 막힌 조건이면 0', () => {
    fc.assert(
      fc.property(stealInputArb, (input) => {
        fc.pre(input.actorClass !== DM)
        const chance = stealChance(input)
        expect(chance).toBeLessThanOrEqual(65)
        if (blockedForNonDm(input)) expect(chance).toBe(0)
      }),
    )
  })
})

describe('listPeekItems 부분열·불변', () => {
  const itemsArb = fc.array(
    fc.record({
      name: fc.constantFrom('소주', '단검', '반지', '빵'),
      bits: fc.subarray([OHIDDN, OINVIS, OSCENE]),
    }),
    { maxLength: 8 },
  )

  it('결과는 입력 이름 순서의 부분열이고 입력을 바꾸지 않는다', () => {
    fc.assert(
      fc.property(itemsArb, fc.boolean(), (specs, seesInvisible) => {
        const items = specs.map((s, i) => makeItem(`i${i}`, s.name, flagsHex(...s.bits)))
        const snapshot = structuredClone(items)
        const names = listPeekItems(items, seesInvisible ? flagsHex(PDINVI) : flagsHex())

        let cursor = 0
        for (const name of names) {
          while (cursor < items.length && items[cursor]?.name !== name) cursor++
          expect(cursor).toBeLessThan(items.length)
          cursor++
        }
        const visible = specs.filter(
          (s) =>
            !s.bits.includes(OHIDDN) &&
            !s.bits.includes(OSCENE) &&
            (seesInvisible || !s.bits.includes(OINVIS)),
        )
        expect(names).toEqual(visible.map((s) => s.name))
        expect(items).toEqual(snapshot)
      }),
    )
  })
})
