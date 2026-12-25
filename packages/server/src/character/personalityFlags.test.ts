import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from 'shared'
import {
  isHiddenActive,
  projectPersonalityFlags,
  setHidden,
  setDmInvisible,
  setChaos,
  setWimpy,
  setFamily,
  setFamilyRecall,
  setChannelRefusal,
} from './personalityFlags.js'
import { F_ISSET } from '../world/hexFlags.js'
import { CURRENT_CHARACTER_SCHEMA_VERSION } from '../repo/characterBackfill.js'

/**
 * 성격 플래그 변환·갱신 seam 테스트.
 *
 * anti-drift 원칙(flags.test.ts와 같음): 기대 비트는 hexFlags 상수에서 가져오지 않고 리터럴
 * (1·10·14·28·55)로 적는다. 상수에서 파생하면 상수 값이 바뀌어도 테스트가 함께 움직인다.
 */

const ZERO16 = '0000000000000000'
const NOW = 1000

function makeCharacter(over: Partial<Character> = {}): Character {
  return {
    _id: 'c-1',
    name: '테스토스',
    class: 1,
    race: 1,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 1,
    hpCurrent: 20,
    mpCurrent: 20,
    level: 10,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: CURRENT_CHARACTER_SCHEMA_VERSION,
    accountId: 'a-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...over,
  }
}

/** hex에서 세팅된 비트 인덱스를 오름차순으로 뽑는다(8바이트=64비트 전수 조회). */
function setBits(hex: string): number[] {
  const bits: number[] = []
  for (let bit = 0; bit < 64; bit++) {
    if (F_ISSET(hex, bit)) bits.push(bit)
  }
  return bits
}

describe('projectPersonalityFlags — 성격 플래그 5종 비트 변환', () => {
  it('무효과 캐릭터는 16자 0을 반환한다', () => {
    const hex = projectPersonalityFlags(makeCharacter(), NOW)
    expect(hex).toBe(ZERO16)
    expect(hex).toHaveLength(16)
  })

  it.each<[string, Partial<Character>, number]>([
    ['hidden', { hidden: { until: NOW } }, 1],
    ['dmInvisible', { dmInvisible: true }, 10],
    ['wimpy', { wimpy: { threshold: 2 } }, 14],
    ['chaos', { chaos: true }, 28],
    ['family', { family: { id: 1 } }, 55],
  ])('%s 단독 활성은 정확히 한 비트만 세운다', (_name, over, bit) => {
    const hex = projectPersonalityFlags(makeCharacter(over), NOW)
    expect(hex).toHaveLength(16)
    expect(setBits(hex)).toEqual([bit])
  })

  it('은신 경계: until === now면 활성이다', () => {
    expect(
      setBits(projectPersonalityFlags(makeCharacter({ hidden: { until: NOW } }), NOW)),
    ).toEqual([1])
  })

  it('은신 경계: until === now - 1이면 비활성이다', () => {
    const hex = projectPersonalityFlags(makeCharacter({ hidden: { until: NOW - 1 } }), NOW)
    expect(hex).toBe(ZERO16)
  })

  it('꺼짐 값(null·false)은 비트를 세우지 않는다', () => {
    const c = makeCharacter({
      hidden: null,
      dmInvisible: false,
      chaos: false,
      wimpy: null,
      family: null,
    })
    expect(projectPersonalityFlags(c, NOW)).toBe(ZERO16)
  })

  it('5필드 동시 활성은 [1, 10, 14, 28, 55]를 세운다', () => {
    const c = makeCharacter({
      hidden: { until: NOW + 300 },
      dmInvisible: true,
      chaos: true,
      wimpy: { threshold: 10 },
      family: { id: 3 },
    })
    const hex = projectPersonalityFlags(c, NOW)
    expect(hex).toHaveLength(16)
    expect(setBits(hex)).toEqual([1, 10, 14, 28, 55])
  })
})

describe('isHiddenActive — 은신 활성 판정(until >= now)', () => {
  it('hidden이 null이면 비활성이다', () => {
    expect(isHiddenActive(makeCharacter({ hidden: null }), NOW)).toBe(false)
  })

  it('hidden 키가 없으면 비활성이다', () => {
    const c = makeCharacter()
    expect('hidden' in c).toBe(false)
    expect(isHiddenActive(c, NOW)).toBe(false)
  })

  it('until === now면 활성이다', () => {
    expect(isHiddenActive(makeCharacter({ hidden: { until: NOW } }), NOW)).toBe(true)
  })

  it('until === now - 1이면 만료(비활성)다', () => {
    expect(isHiddenActive(makeCharacter({ hidden: { until: NOW - 1 } }), NOW)).toBe(false)
  })
})

describe('성격 플래그 갱신 seam', () => {
  describe('켜기', () => {
    it('setHidden은 { until }을 대입한다', () => {
      expect(setHidden(makeCharacter(), 500).hidden).toEqual({ until: 500 })
    })
    it('setDmInvisible(true)는 true를 대입한다', () => {
      expect(setDmInvisible(makeCharacter(), true).dmInvisible).toBe(true)
    })
    it('setChaos(true)는 true를 대입한다', () => {
      expect(setChaos(makeCharacter(), true).chaos).toBe(true)
    })
    it('setWimpy는 { threshold }를 대입한다', () => {
      expect(setWimpy(makeCharacter(), 10).wimpy).toEqual({ threshold: 10 })
    })
    it('setFamily는 { id }를 대입한다', () => {
      expect(setFamily(makeCharacter(), 7).family).toEqual({ id: 7 })
    })
  })

  describe('끄기 — 키를 지우지 않고 null/false를 대입한다(D3)', () => {
    it('setHidden(c, null)은 hidden 키를 null로 남긴다', () => {
      const r = setHidden(makeCharacter({ hidden: { until: 5 } }), null)
      expect('hidden' in r).toBe(true)
      expect(r.hidden).toBeNull()
    })
    it('setWimpy(c, null)은 wimpy 키를 null로 남긴다', () => {
      const r = setWimpy(makeCharacter({ wimpy: { threshold: 2 } }), null)
      expect('wimpy' in r).toBe(true)
      expect(r.wimpy).toBeNull()
    })
    it('setFamily(c, null)은 family 키를 null로 남긴다', () => {
      const r = setFamily(makeCharacter({ family: { id: 1 } }), null)
      expect('family' in r).toBe(true)
      expect(r.family).toBeNull()
    })
    it('setDmInvisible(c, false)는 dmInvisible 키를 false로 남긴다', () => {
      const r = setDmInvisible(makeCharacter({ dmInvisible: true }), false)
      expect('dmInvisible' in r).toBe(true)
      expect(r.dmInvisible).toBe(false)
    })
    it('setChaos(c, false)는 chaos 키를 false로 남긴다', () => {
      const r = setChaos(makeCharacter({ chaos: true }), false)
      expect('chaos' in r).toBe(true)
      expect(r.chaos).toBe(false)
    })
  })

  describe('setFamilyRecall (PFRTUN 패거리 귀환, D7)', () => {
    it('setFamilyRecall(c, true)는 true를 대입한 새 객체를 돌려주고 원본은 그대로다', () => {
      const input = makeCharacter({ family: { id: 3 } })
      const before = structuredClone(input)
      const result = setFamilyRecall(input, true)
      expect(result.familyRecall).toBe(true)
      expect(result).not.toBe(input)
      expect(input).toEqual(before)
    })
    it('setFamilyRecall(c, false)는 familyRecall 키를 false로 남긴다(삭제하지 않는다)', () => {
      const r = setFamilyRecall(makeCharacter({ familyRecall: true }), false)
      expect('familyRecall' in r).toBe(true)
      expect(r.familyRecall).toBe(false)
    })
  })

  describe('setChannelRefusal (PIGNOR·PNOBRD·PNOBR2 수신 거부, D11)', () => {
    it.each(['noTells', 'noBroadcast', 'noCheer'] as const)(
      'setChannelRefusal(c, %s, true)는 true를 대입한 새 객체를 돌려주고 원본은 그대로다',
      (field) => {
        const input = makeCharacter()
        const before = structuredClone(input)
        const result = setChannelRefusal(input, field, true)
        expect(result[field]).toBe(true)
        expect(result).not.toBe(input)
        expect(input).toEqual(before)
      },
    )
    it('false는 키를 false로 남긴다(삭제하지 않는다)', () => {
      const r = setChannelRefusal(makeCharacter({ noTells: true }), 'noTells', false)
      expect('noTells' in r).toBe(true)
      expect(r.noTells).toBe(false)
    })
  })

  describe('입력 불변', () => {
    it.each<[string, (c: Character) => Character]>([
      ['setHidden', (c) => setHidden(c, 500)],
      ['setDmInvisible', (c) => setDmInvisible(c, true)],
      ['setChaos', (c) => setChaos(c, true)],
      ['setWimpy', (c) => setWimpy(c, 10)],
      ['setFamily', (c) => setFamily(c, 7)],
    ])('%s는 입력을 변경하지 않고 새 객체를 반환한다', (_name, update) => {
      const input = makeCharacter({
        hidden: { until: 1 },
        dmInvisible: false,
        chaos: false,
        wimpy: { threshold: 3 },
        family: { id: 2 },
      })
      const before = structuredClone(input)
      const result = update(input)
      expect(input).toEqual(before)
      expect(result).not.toBe(input)
    })
  })

  describe('범위 밖 입력은 RangeError', () => {
    it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'setHidden(c, %s)는 RangeError를 던진다',
      (until) => {
        expect(() => setHidden(makeCharacter(), until)).toThrow(RangeError)
      },
    )
    it.each([1, 0, 2.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'setWimpy(c, %s)는 RangeError를 던진다',
      (threshold) => {
        expect(() => setWimpy(makeCharacter(), threshold)).toThrow(RangeError)
      },
    )
    it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'setFamily(c, %s)는 RangeError를 던진다',
      (id) => {
        expect(() => setFamily(makeCharacter(), id)).toThrow(RangeError)
      },
    )
  })

  describe('경계값 허용', () => {
    it('setHidden(c, 0)은 허용된다', () => {
      expect(setHidden(makeCharacter(), 0).hidden).toEqual({ until: 0 })
    })
    it('setWimpy(c, 2)는 허용된다', () => {
      expect(setWimpy(makeCharacter(), 2).wimpy).toEqual({ threshold: 2 })
    })
    it('setFamily(c, 1)은 허용된다', () => {
      expect(setFamily(makeCharacter(), 1).family).toEqual({ id: 1 })
    })
  })

  describe('스키마 정합', () => {
    it('켜기 결과가 characterSchema.parse를 통과한다', () => {
      let c = setHidden(makeCharacter(), 0)
      c = setDmInvisible(c, true)
      c = setChaos(c, true)
      c = setWimpy(c, 2)
      c = setFamily(c, 1)
      expect(() => characterSchema.parse(c)).not.toThrow()
    })
    it('끄기 결과가 characterSchema.parse를 통과한다', () => {
      let c = setHidden(makeCharacter(), null)
      c = setDmInvisible(c, false)
      c = setChaos(c, false)
      c = setWimpy(c, null)
      c = setFamily(c, null)
      expect(() => characterSchema.parse(c)).not.toThrow()
    })
  })
})
