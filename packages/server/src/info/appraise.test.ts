import { describe, it, expect } from 'vitest'
import { appraiseResultSchema, type AppraiseTrait } from 'shared'
import { INVINCIBLE, THIEF } from '../combat/constants.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { pairObject } from '../items/objectPairing.js'
import { ONOFEM, ONOMAG, OGOODO, OEVILO, OENCHA, ONOMAL } from '../items/flags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { APPRAISE_MESSAGES, isAppraiser, judgeAppraise } from './appraise.js'

/**
 * 감정 순수 판정 — 원본 `info_obj`(command3.c:958-1045). 문구 상수·직업 게이트·값 판정(이름·사용회수·
 * 종류·무기 종류·주사위·방어력·특성)을 고정한다. 문구 조립은 클라이언트 몫이라 여기서는 값만 본다.
 */

describe('APPRAISE_MESSAGES — 원본 거부 문구', () => {
  it.each([
    // command3.c:971
    ['notThief', '도둑만 물건을 감정할수 있습니다.'],
    // command3.c:976
    ['noArg', '무엇을 감정하실려구요?'],
    // command3.c:985 — 띄어쓰기 없는 "그런것을"(비교의 "그런 것을"과 다르다)
    ['notCarried', '당신은 그런것을 갖고 있지 않습니다.'],
  ] as const)('%s는 원문 "%s"다', (key, text) => {
    expect(APPRAISE_MESSAGES[key]).toBe(text)
  })

  it('문구는 정확히 세 개다', () => {
    expect(Object.keys(APPRAISE_MESSAGES)).toHaveLength(3)
  })
})

describe('isAppraiser — 직업 게이트(command3.c:970)', () => {
  it.each([THIEF, INVINCIBLE, 10, 11, 12])('class %i는 감정할 수 있다', (cls) => {
    expect(isAppraiser(cls)).toBe(true)
  })

  it.each([0, 1, 2, 3, 4, 5, 6, 7])('class %i는 감정할 수 없다', (cls) => {
    expect(isAppraiser(cls)).toBe(false)
  })
})

function appraise(overrides: Parameters<typeof makeObjectInstance>[0] = {}) {
  return judgeAppraise(pairObject(makeObjectInstance({ name: '물건', ...overrides })))
}

describe('judgeAppraise — 종류(command3.c:995-1026)', () => {
  it.each([
    [0, 'sharp'],
    [1, 'thrust'],
    [2, 'blunt'],
    [3, 'pole'],
    [4, 'missile'],
  ] as const)('type %i는 weapon·%s이고 주사위를 싣는다', (type, weaponClass) => {
    const result = appraise({ type, sdice: 8, ndice: 2, pdice: 3, adjustment: 1, armor: 7 })

    expect(result).toMatchObject({
      category: 'weapon',
      weaponClass,
      dice: { sdice: 8, ndice: 2, pdice: 3, adjustment: 1 },
      armor: null,
    })
    expect(appraiseResultSchema.safeParse(result).success).toBe(true)
  })

  it.each([
    [5, 'armor'],
    [6, 'potion'],
    [7, 'scroll'],
    [8, 'wand'],
    [9, 'container'],
    [10, 'none'],
    [11, 'key'],
    [12, 'light'],
    [13, 'misc'],
    [14, 'none'],
  ] as const)('type %i는 category %s이고 무기 종류·주사위가 없다', (type, category) => {
    const result = appraise({ type, sdice: 8, ndice: 2, pdice: 3, armor: 7 })

    expect(result.category).toBe(category)
    expect(result.weaponClass).toBeNull()
    expect(result.dice).toBeNull()
    expect(result.armor).toBe(category === 'armor' ? 7 : null)
    expect(appraiseResultSchema.safeParse(result).success).toBe(true)
  })

  it('이름은 템플릿 name, 사용회수는 인스턴스 shotscur다(command3.c:990·993)', () => {
    const result = appraise({ name: '장검', shotscur: 17, shotsmax: 30, type: 1 })

    expect(result).toMatchObject({ type: 'info:result', action: 'appraise', item: '장검' })
    expect(result.shotscur).toBe(17)
  })

  it('조정치 0인 무기도 adjustment 0을 그대로 싣는다(괄호 여부는 클라이언트가 정한다)', () => {
    expect(appraise({ type: 0, adjustment: 0 }).dice?.adjustment).toBe(0)
  })
})

// 원본 strcat 순서와 문구(command3.c:1029-1034).
const TRAIT_ROWS: readonly (readonly [number, AppraiseTrait, string])[] = [
  [ONOMAG, 'noMage', '도술사 불제자 거부, '],
  [OGOODO, 'goodOnly', '선한 사람용, '],
  [OEVILO, 'evilOnly', '악한 사람용, '],
  [OENCHA, 'enchanted', '빙의 되있음, '],
  [ONOMAL, 'noMale', '남성 금지, '],
  [ONOFEM, 'noFemale', '여성 금지, '],
]

/** 6비트 부분집합 마스크(0..63) → 원본 순서로 고른 행. */
function rowsOf(mask: number) {
  return TRAIT_ROWS.filter((_, i) => (mask & (1 << i)) !== 0)
}

describe('judgeAppraise — 특성(command3.c:1028-1043)', () => {
  it('특성 비트가 없으면 traits는 빈 배열이다', () => {
    expect(appraise().traits).toEqual([])
  })

  it('64가지 비트 조합 모두 원본 strcat 순서대로 traits를 싣는다', () => {
    for (let mask = 0; mask < 1 << TRAIT_ROWS.length; mask += 1) {
      const rows = rowsOf(mask)
      const result = appraise({ flags: flagsHex(...rows.map(([bit]) => bit)) })

      expect(result.traits).toEqual(rows.map(([, trait]) => trait))
      expect(appraiseResultSchema.safeParse(result).success).toBe(true)
    }
  })
})

/** EUC-KR 바이트 길이 — 이 문구들의 한글 음절은 모두 KS X 1001 2바이트, 나머지는 ASCII 1바이트다. */
function eucKrByteLength(text: string): number {
  return [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 0x80 ? 1 : 2), 0)
}

describe('D11 동치 — 원본 strlen(str) > 11 ⇔ traits.length > 0', () => {
  // command3.c:1028
  const PREFIX = '특성 : '

  it('"특성 : "은 7바이트, 가장 짧은 항목 "남성 금지, "·"여성 금지, "는 11바이트다', () => {
    expect(eucKrByteLength(PREFIX)).toBe(7)
    const lengths = TRAIT_ROWS.map(([, , text]) => eucKrByteLength(text))
    expect(Math.min(...lengths)).toBe(11)
    expect(eucKrByteLength('남성 금지, ')).toBe(11)
  })

  it('64가지 조합 모두 원본 바이트 판정과 traits 비어 있지 않음이 같다', () => {
    for (let mask = 0; mask < 1 << TRAIT_ROWS.length; mask += 1) {
      const rows = rowsOf(mask)
      const original = PREFIX + rows.map(([, , text]) => text).join('')
      const result = appraise({ flags: flagsHex(...rows.map(([bit]) => bit)) })

      expect(eucKrByteLength(original) > 11).toBe(result.traits.length > 0)
    }
  })
})
