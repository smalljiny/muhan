import fc from 'fast-check'
import { FAMILY_DISSOLVED_BOSS, familyNameSchema } from 'shared'
import { describe, expect, it } from 'vitest'
import { toShownBossName, toShownFamilyName } from './familyName.js'

/** 저장된 패거리 이름·두목 이름을 이벤트에 싣는 값으로 바꾸는 규칙(stored-family-names 스펙 §3.2). */

/** 금지 문자, 해체 표시의 조각, 정상 글자를 섞어 경계에 몰리게 한 저장된 이름. */
const trickyNameArb = fc
  .array(
    fc.constantFrom(
      '*',
      '해',
      '체',
      '낭',
      'a',
      '\u200B',
      '\u200D',
      '\u3164',
      '\u{E0041}',
      '\uD800',
    ),
    { minLength: 1, maxLength: 14 },
  )
  .map((chars) => chars.join(''))
const storedNameArb = fc.oneof(trickyNameArb, fc.string({ unit: 'binary', minLength: 1 }))

describe('toShownFamilyName', () => {
  it.each([
    ['정상 이름은 그대로다', '낭인', '낭인'],
    ['가운데 금지 문자를 지운다', '낭\u200B인', '낭인'],
    ['앞뒤 금지 문자를 지운다', '\u3164낭인\u200D', '낭인'],
    ['금지 문자뿐이면 이름없음이다', '\u200B\u3164', '이름없음'],
    ['지우고 나서 해체 표시가 되면 이름없음이다', '*해\u200B체*', '이름없음'],
  ])('%s', (_label, stored, shown) => {
    expect(toShownFamilyName(stored)).toBe(shown)
  })

  it('해체 표시 사례의 전제 — 지운 값이 해체 표시와 같다', () => {
    expect('*해\u200B체*'.replace('\u200B', '')).toBe(FAMILY_DISSOLVED_BOSS)
  })

  it('어떤 저장된 이름도 이름 스키마를 통과하는 값이 된다', () => {
    fc.assert(
      fc.property(storedNameArb, (stored) => {
        const shown = toShownFamilyName(stored)
        expect(familyNameSchema.safeParse(shown).success).toBe(true)
        if (familyNameSchema.safeParse(stored).success) expect(shown).toBe(stored)
      }),
    )
  })
})

describe('toShownBossName', () => {
  it.each([
    ['정상 이름은 그대로다', '가람', '가람'],
    ['금지 문자를 지운다', '가\u200B람', '가람'],
    ['금지 문자뿐이면 누군가다', '\u200B', '누군가'],
    ['40자는 그대로다', '가'.repeat(40), '가'.repeat(40)],
    ['41자는 40자로 자른다', '가'.repeat(41), '가'.repeat(40)],
    ['경계의 이모지를 반쪽 내지 않는다', `${'a'.repeat(39)}😀😀`, `${'a'.repeat(39)}😀`],
  ])('%s', (_label, stored, shown) => {
    expect(toShownBossName(stored)).toBe(shown)
  })
})
