import { describe, it, expect } from 'vitest'
import { characterSchema, type Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { INDEFINITE_UNTIL } from '../combat/statusEffects.js'
import { shiftCharacterTimers } from './timerShift.js'

/** 오프라인 경과 틱 — 테스트 전반이 공유하는 이동량. */
const DELTA = 3_600

/** 마지막 접속 틱 — 만료 판정(D7)의 기준점. */
const LAST_SEEN = 1_765_000_000

describe('shiftCharacterTimers', () => {
  describe('buffs', () => {
    it('모든 엔트리의 until을 delta만큼 민다', () => {
      const character = makeCharacter({
        buffs: { 5: { until: LAST_SEEN + 10 }, 12: { until: LAST_SEEN + 200 } },
      })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.buffs).toEqual({
        5: { until: LAST_SEEN + 10 + DELTA },
        12: { until: LAST_SEEN + 200 + DELTA },
      })
    })

    it('INDEFINITE_UNTIL 버프는 그대로 둔다', () => {
      const character = makeCharacter({
        buffs: { 5: { until: INDEFINITE_UNTIL }, 12: { until: LAST_SEEN } },
      })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.buffs).toEqual({
        5: { until: INDEFINITE_UNTIL },
        12: { until: LAST_SEEN + DELTA },
      })
    })

    it('빈 buffs 컨테이너는 빈 객체로 유지한다', () => {
      const character = makeCharacter({ buffs: {} })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.buffs).toEqual({})
    })

    it('buffs 키가 없으면 결과에도 키를 만들지 않는다', () => {
      const character = makeCharacter()
      expect('buffs' in character).toBe(false)

      const result = shiftCharacterTimers(character, DELTA)

      expect('buffs' in result).toBe(false)
    })

    it('값이 undefined인 엔트리는 결과에 키를 만들지 않는다', () => {
      const character: Character = {
        ...makeCharacter(),
        buffs: { 5: undefined, 12: { until: 100 } },
      }

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.buffs).toEqual({ 12: { until: 100 + DELTA } })
      expect(Object.keys(result.buffs ?? {})).toEqual(['12'])
    })
  })

  describe('statusEffects', () => {
    it('다섯 효과의 until을 모두 밀고 poison·disease의 interval은 그대로 둔다', () => {
      const character = makeCharacter({
        statusEffects: {
          poison: { until: LAST_SEEN + 1, interval: 6 },
          disease: { until: LAST_SEEN + 2, interval: 9 },
          blind: { until: LAST_SEEN + 3 },
          silence: { until: LAST_SEEN + 4 },
          fear: { until: LAST_SEEN + 5 },
        },
      })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.statusEffects).toEqual({
        poison: { until: LAST_SEEN + 1 + DELTA, interval: 6 },
        disease: { until: LAST_SEEN + 2 + DELTA, interval: 9 },
        blind: { until: LAST_SEEN + 3 + DELTA },
        silence: { until: LAST_SEEN + 4 + DELTA },
        fear: { until: LAST_SEEN + 5 + DELTA },
      })
    })

    it('INDEFINITE_UNTIL인 poison·disease·blind는 그대로 둔다(D11)', () => {
      const character = makeCharacter({
        statusEffects: {
          poison: { until: INDEFINITE_UNTIL, interval: 6 },
          disease: { until: INDEFINITE_UNTIL, interval: 9 },
          blind: { until: INDEFINITE_UNTIL },
        },
      })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.statusEffects).toEqual({
        poison: { until: INDEFINITE_UNTIL, interval: 6 },
        disease: { until: INDEFINITE_UNTIL, interval: 9 },
        blind: { until: INDEFINITE_UNTIL },
      })
    })

    it('INDEFINITE_UNTIL인 silence·fear는 그대로 둔다(D11)', () => {
      const character = makeCharacter({
        statusEffects: {
          silence: { until: INDEFINITE_UNTIL },
          fear: { until: INDEFINITE_UNTIL },
        },
      })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.statusEffects).toEqual({
        silence: { until: INDEFINITE_UNTIL },
        fear: { until: INDEFINITE_UNTIL },
      })
    })

    it('빈 statusEffects 컨테이너는 빈 객체로 유지한다', () => {
      const character = makeCharacter({ statusEffects: {} })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.statusEffects).toEqual({})
    })

    it('statusEffects 키가 없으면 결과에도 키를 만들지 않는다', () => {
      const character = makeCharacter()
      expect('statusEffects' in character).toBe(false)

      const result = shiftCharacterTimers(character, DELTA)

      expect('statusEffects' in result).toBe(false)
    })

    it('없는 효과·값이 undefined인 효과는 결과에 키를 만들지 않는다', () => {
      const character: Character = {
        ...makeCharacter(),
        statusEffects: { blind: { until: 50 }, fear: undefined },
      }

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.statusEffects).toEqual({ blind: { until: 50 + DELTA } })
      expect(Object.keys(result.statusEffects ?? {})).toEqual(['blind'])
    })
  })

  describe('hidden', () => {
    it('{ until }이면 until을 delta만큼 민다', () => {
      const character = makeCharacter({ hidden: { until: LAST_SEEN + 30 } })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.hidden).toEqual({ until: LAST_SEEN + 30 + DELTA })
    })

    it('INDEFINITE_UNTIL이면 그대로 둔다', () => {
      const character = makeCharacter({ hidden: { until: INDEFINITE_UNTIL } })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.hidden).toEqual({ until: INDEFINITE_UNTIL })
    })

    it('null이면 null을 유지한다', () => {
      const character = makeCharacter({ hidden: null })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.hidden).toBeNull()
    })

    it('키가 없으면 결과에도 키를 만들지 않는다', () => {
      const character = makeCharacter()
      expect('hidden' in character).toBe(false)

      const result = shiftCharacterTimers(character, DELTA)

      expect('hidden' in result).toBe(false)
    })
  })

  describe('upDmg', () => {
    it('{until, readyAt}이면 둘 다 delta만큼 민다', () => {
      const character = makeCharacter({ upDmg: { until: 1_120, readyAt: 2_200 } })

      const result = shiftCharacterTimers(character, 1_000)

      expect(result.upDmg).toEqual({ until: 2_120, readyAt: 3_200 })
    })

    it('until이 null(꺼짐)이면 null을 유지하고 readyAt만 민다', () => {
      const character = makeCharacter({ upDmg: { until: null, readyAt: 2_200 } })

      const result = shiftCharacterTimers(character, 1_000)

      expect(result.upDmg).toEqual({ until: null, readyAt: 3_200 })
    })

    it('null이면 null을 유지한다', () => {
      const character = makeCharacter({ upDmg: null })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.upDmg).toBeNull()
    })

    it('키가 없으면 결과에도 키를 만들지 않는다', () => {
      const character = makeCharacter()
      expect('upDmg' in character).toBe(false)

      const result = shiftCharacterTimers(character, DELTA)

      expect('upDmg' in result).toBe(false)
    })

    it('입력을 바꾸지 않고 새 참조를 돌려준다', () => {
      const character = makeCharacter({ upDmg: { until: 1_120, readyAt: 2_200 } })
      const before = structuredClone(character)

      const result = shiftCharacterTimers(character, 1_000)

      expect(character).toEqual(before)
      expect(result.upDmg).not.toBe(character.upDmg)
    })

    it('센티널을 넘는 결과를 INDEFINITE_UNTIL - 1로 자른다(스키마 z.int() 보존)', () => {
      const nearMax = INDEFINITE_UNTIL - 10
      const character = makeCharacter({ upDmg: { until: nearMax, readyAt: nearMax } })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.upDmg).toEqual({
        until: INDEFINITE_UNTIL - 1,
        readyAt: INDEFINITE_UNTIL - 1,
      })
      expect(() => characterSchema.parse(result)).not.toThrow()
    })
  })

  describe('selfBuffs', () => {
    it('엔트리마다 until·readyAt을 delta만큼 민다', () => {
      const character = makeCharacter({
        selfBuffs: {
          haste: { until: 1_120, readyAt: 1_600 },
          meditate: { until: 1_210, readyAt: 1_700 },
        },
      })

      const result = shiftCharacterTimers(character, 1_000)

      expect(result.selfBuffs).toEqual({
        haste: { until: 2_120, readyAt: 2_600 },
        meditate: { until: 2_210, readyAt: 2_700 },
      })
    })

    it('until이 null(꺼짐)이면 null을 유지하고 readyAt만 민다', () => {
      const character = makeCharacter({ selfBuffs: { pray: { until: null, readyAt: 2_200 } } })

      const result = shiftCharacterTimers(character, 1_000)

      expect(result.selfBuffs).toEqual({ pray: { until: null, readyAt: 3_200 } })
    })

    it('키가 없으면 결과에도 키를 만들지 않는다', () => {
      const character = makeCharacter()
      expect('selfBuffs' in character).toBe(false)

      const result = shiftCharacterTimers(character, DELTA)

      expect('selfBuffs' in result).toBe(false)
    })

    it('없는 엔트리는 만들지 않는다(빈 객체·undefined 엔트리 포함)', () => {
      const empty = shiftCharacterTimers(makeCharacter({ selfBuffs: {} }), DELTA)
      expect(empty.selfBuffs).toEqual({})

      const sparse = shiftCharacterTimers(
        makeCharacter({ selfBuffs: { power: { until: 10, readyAt: 20 }, haste: undefined } }),
        DELTA,
      )
      expect(Object.keys(sparse.selfBuffs ?? {})).toEqual(['power'])
    })

    it('입력을 바꾸지 않고 컨테이너·엔트리 모두 새 참조를 돌려준다', () => {
      const character = makeCharacter({
        selfBuffs: { accurate: { until: 1_120, readyAt: 1_700 } },
      })
      const before = structuredClone(character)

      const result = shiftCharacterTimers(character, 1_000)

      expect(character).toEqual(before)
      expect(result.selfBuffs).not.toBe(character.selfBuffs)
      expect(result.selfBuffs?.accurate).not.toBe(character.selfBuffs?.accurate)
    })

    it('미래 readyAt도 하한 클램프(MIN(t, ltime)) 없이 그대로 delta만큼 민다(D11)', () => {
      // readyAt이 마지막 접속보다 훨씬 미래여도 깎지 않는다 — 원본 MIN 클램프를 옮기지 않는다.
      const farFuture = LAST_SEEN + 100_000
      const character = makeCharacter({
        selfBuffs: { haste: { until: null, readyAt: farFuture } },
        lastSeenTick: LAST_SEEN,
      })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.selfBuffs).toEqual({ haste: { until: null, readyAt: farFuture + DELTA } })
      expect(() => characterSchema.parse(result)).not.toThrow()
    })
  })

  describe('trapPrepare', () => {
    it.each([true, false])('active %s — active는 두고 readyAt만 민다', (active) => {
      const character = makeCharacter({ trapPrepare: { active, readyAt: 1_015 } })

      const result = shiftCharacterTimers(character, 1_000)

      expect(result.trapPrepare).toEqual({ active, readyAt: 2_015 })
    })

    it('null이면 null을 유지한다', () => {
      const character = makeCharacter({ trapPrepare: null })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.trapPrepare).toBeNull()
    })

    it('키가 없으면 결과에도 키를 만들지 않는다', () => {
      const character = makeCharacter()
      expect('trapPrepare' in character).toBe(false)

      const result = shiftCharacterTimers(character, DELTA)

      expect('trapPrepare' in result).toBe(false)
    })

    it('입력을 바꾸지 않고 새 참조를 돌려준다', () => {
      const character = makeCharacter({ trapPrepare: { active: true, readyAt: 1_015 } })
      const before = structuredClone(character)

      const result = shiftCharacterTimers(character, 1_000)

      expect(character).toEqual(before)
      expect(result.trapPrepare).not.toBe(character.trapPrepare)
    })

    it('센티널을 넘는 결과를 INDEFINITE_UNTIL - 1로 자른다(스키마 z.int() 보존)', () => {
      const character = makeCharacter({
        trapPrepare: { active: false, readyAt: INDEFINITE_UNTIL - 10 },
      })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.trapPrepare).toEqual({ active: false, readyAt: INDEFINITE_UNTIL - 1 })
      expect(() => characterSchema.parse(result)).not.toThrow()
    })
  })

  it('이미 만료된 엔트리(until < lastSeenTick)도 똑같이 민다(D7)', () => {
    const character = makeCharacter({
      lastSeenTick: LAST_SEEN,
      buffs: { 5: { until: LAST_SEEN - 100 } },
      statusEffects: { poison: { until: LAST_SEEN - 50, interval: 6 } },
      hidden: { until: LAST_SEEN - 1 },
    })

    const result = shiftCharacterTimers(character, DELTA)

    expect(result.buffs).toEqual({ 5: { until: LAST_SEEN - 100 + DELTA } })
    expect(result.statusEffects).toEqual({
      poison: { until: LAST_SEEN - 50 + DELTA, interval: 6 },
    })
    expect(result.hidden).toEqual({ until: LAST_SEEN - 1 + DELTA })
  })

  it('dailyUses.lastReset·lastSeenTick·기타 필드는 바꾸지 않는다(D9)', () => {
    const character = makeCharacter({
      lastSeenTick: LAST_SEEN,
      gold: 777,
      wimpy: { threshold: 10 },
      buffs: { 5: { until: LAST_SEEN + 10 } },
    })

    const result = shiftCharacterTimers(character, DELTA)

    const { buffs: _resultBuffs, ...resultRest } = result
    const { buffs: _inputBuffs, ...inputRest } = character
    expect(resultRest).toEqual(inputRest)
    expect(result.dailyUses.fullHeal.lastReset).toBe(character.dailyUses.fullHeal.lastReset)
    expect(result.lastSeenTick).toBe(LAST_SEEN)
  })

  it('입력을 바꾸지 않고 새 컨테이너를 돌려준다', () => {
    const character = makeCharacter({
      lastSeenTick: LAST_SEEN,
      buffs: { 5: { until: LAST_SEEN + 10 } },
      statusEffects: {
        poison: { until: LAST_SEEN + 1, interval: 6 },
        disease: { until: LAST_SEEN + 2, interval: 9 },
        blind: { until: LAST_SEEN + 3 },
        silence: { until: LAST_SEEN + 4 },
        fear: { until: LAST_SEEN + 5 },
      },
      hidden: { until: LAST_SEEN + 30 },
    })
    const before = structuredClone(character)

    const result = shiftCharacterTimers(character, DELTA)

    expect(character).toEqual(before)
    expect(result).not.toBe(character)
    expect(result.buffs).not.toBe(character.buffs)
    expect(result.buffs?.[5]).not.toBe(character.buffs?.[5])
    expect(result.statusEffects).not.toBe(character.statusEffects)
    expect(result.statusEffects?.poison).not.toBe(character.statusEffects?.poison)
    expect(result.hidden).not.toBe(character.hidden)
  })

  /**
   * 상한 클램프 — 센티널이 아닌 until에 delta를 더한 값이 무기한 센티널 이상이 되면
   * `INDEFINITE_UNTIL - 1`로 자른다. 넘치면 스키마 `z.int()` 위반으로 저장·hydrate가 실패하고,
   * 센티널과 같아지면 무기한으로 오인된다.
   */
  describe('상한 클램프', () => {
    const NEAR_MAX = INDEFINITE_UNTIL - 10

    it('센티널을 넘는 결과를 INDEFINITE_UNTIL - 1로 자른다(buffs·statusEffects·hidden)', () => {
      const character = makeCharacter({
        buffs: { 5: { until: NEAR_MAX } },
        statusEffects: {
          poison: { until: NEAR_MAX, interval: 6 },
          fear: { until: NEAR_MAX },
        },
        hidden: { until: NEAR_MAX },
      })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.buffs).toEqual({ 5: { until: INDEFINITE_UNTIL - 1 } })
      expect(result.statusEffects).toEqual({
        poison: { until: INDEFINITE_UNTIL - 1, interval: 6 },
        fear: { until: INDEFINITE_UNTIL - 1 },
      })
      expect(result.hidden).toEqual({ until: INDEFINITE_UNTIL - 1 })
      expect(() => characterSchema.parse(result)).not.toThrow()
    })

    it('결과가 정확히 센티널과 같아지면 INDEFINITE_UNTIL - 1로 자른다', () => {
      const character = makeCharacter({ buffs: { 5: { until: INDEFINITE_UNTIL - DELTA } } })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.buffs).toEqual({ 5: { until: INDEFINITE_UNTIL - 1 } })
    })

    it('결과가 정확히 상한(INDEFINITE_UNTIL - 1)이면 그대로 둔다', () => {
      const character = makeCharacter({ buffs: { 5: { until: INDEFINITE_UNTIL - 1 - DELTA } } })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.buffs).toEqual({ 5: { until: INDEFINITE_UNTIL - 1 } })
    })

    it('상한 미만 결과는 자르지 않는다', () => {
      const character = makeCharacter({ buffs: { 5: { until: INDEFINITE_UNTIL - 2 - DELTA } } })

      const result = shiftCharacterTimers(character, DELTA)

      expect(result.buffs).toEqual({ 5: { until: INDEFINITE_UNTIL - 2 } })
    })
  })

  describe('양의 정수가 아닌 delta', () => {
    it.each([0, -5, 1.5, Number.NaN])('delta=%s이면 타이머를 바꾸지 않는다', (delta) => {
      const character = makeCharacter({
        buffs: { 5: { until: 100 } },
        statusEffects: { poison: { until: 200, interval: 5 } },
        hidden: { until: 300 },
      })

      const result = shiftCharacterTimers(character, delta)

      expect(result).toEqual(character)
    })
  })

  it('결과가 characterSchema.parse를 통과한다', () => {
    const character = makeCharacter({
      lastSeenTick: LAST_SEEN,
      buffs: { 5: { until: LAST_SEEN + 10 }, 12: { until: INDEFINITE_UNTIL } },
      statusEffects: {
        poison: { until: INDEFINITE_UNTIL, interval: 6 },
        disease: { until: LAST_SEEN + 2, interval: 9 },
        blind: { until: LAST_SEEN + 3 },
        silence: { until: LAST_SEEN + 4 },
        fear: { until: LAST_SEEN + 5 },
      },
      hidden: { until: LAST_SEEN + 30 },
    })

    const result = shiftCharacterTimers(character, DELTA)

    expect(() => characterSchema.parse(result)).not.toThrow()
  })
})
