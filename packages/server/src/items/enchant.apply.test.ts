import { describe, it, expect, vi } from 'vitest'
import { F_ISSET } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { applyRandEnchant } from './enchant.js'
import { OENCHA } from './flags.js'

/**
 * applyRandEnchant — 오라클 object.c `rand_enchant` 결과를 속성에 적용한다.
 *
 * 걸리면(draw>50) OENCHA를 켜고 adjustment를 대입, pdice에 더한다. 발동 여부와 무관하게
 * 마지막에 `pdice = MAX(pdice, adjustment)`를 적용한다.
 */

/** 고정 draw를 내는 rng 스텁 — 호출 인자·횟수를 단언한다. */
function fixedRng(draw: number) {
  return vi.fn((_min: number, _max: number) => draw)
}

const BASE = { flags: NO_FLAGS, adjustment: 0, pdice: 1 } as const

describe('applyRandEnchant 경계', () => {
  it.each([
    [1, 0, 1, false],
    [50, 0, 1, false],
    [51, 1, 2, true],
    [90, 1, 2, true],
    [91, 2, 3, true],
    [98, 2, 3, true],
    [99, 3, 4, true],
    [100, 3, 4, true],
  ])('draw=%i → adjustment %i, pdice %i, OENCHA %s', (draw, adjustment, pdice, enchanted) => {
    const rng = fixedRng(draw)
    const result = applyRandEnchant(BASE, rng)
    expect(rng).toHaveBeenCalledTimes(1)
    expect(rng).toHaveBeenCalledWith(1, 100)
    expect(result.adjustment).toBe(adjustment)
    expect(result.pdice).toBe(pdice)
    expect(F_ISSET(result.flags, OENCHA)).toBe(enchanted)
  })
})

describe('applyRandEnchant MAX·대입', () => {
  it('미발동이어도 pdice를 adjustment 이상으로 맞춘다', () => {
    const rng = fixedRng(50)
    const result = applyRandEnchant({ flags: NO_FLAGS, adjustment: 3, pdice: 1 }, rng)
    expect(rng).toHaveBeenCalledTimes(1)
    expect(rng).toHaveBeenCalledWith(1, 100)
    expect(result.pdice).toBe(3)
    expect(result.adjustment).toBe(3)
    expect(F_ISSET(result.flags, OENCHA)).toBe(false)
  })

  it('발동하면 adjustment를 대입한다(기존 값에 더하지 않음)', () => {
    const rng = fixedRng(51)
    const result = applyRandEnchant({ flags: NO_FLAGS, adjustment: 5, pdice: 0 }, rng)
    expect(rng).toHaveBeenCalledTimes(1)
    expect(rng).toHaveBeenCalledWith(1, 100)
    expect(result.adjustment).toBe(1)
    expect(result.pdice).toBe(1)
  })

  it('발동 뒤 pdice += 3이 adjustment보다 작으면 MAX로 올린다', () => {
    const rng = fixedRng(99)
    const result = applyRandEnchant({ flags: NO_FLAGS, adjustment: 0, pdice: -2 }, rng)
    expect(rng).toHaveBeenCalledTimes(1)
    expect(rng).toHaveBeenCalledWith(1, 100)
    expect(result.adjustment).toBe(3)
    expect(result.pdice).toBe(3)
  })
})

describe('applyRandEnchant 불변', () => {
  it('입력을 바꾸지 않고 새 객체를 돌려주며 다른 필드를 그대로 옮긴다', () => {
    const input = {
      name: '롱소드',
      value: 100,
      keys: ['롱소드', '검'] as readonly string[],
      flags: '0800000000000001',
      adjustment: 0,
      pdice: 1,
    }
    const snapshot = structuredClone(input)
    const rng = fixedRng(99)
    const result = applyRandEnchant(input, rng)
    expect(rng).toHaveBeenCalledTimes(1)
    expect(rng).toHaveBeenCalledWith(1, 100)
    expect(input).toEqual(snapshot)
    expect(result).not.toBe(input)
    expect(result.name).toBe('롱소드')
    expect(result.value).toBe(100)
    expect(result.keys).toEqual(['롱소드', '검'])
    expect(result.flags).toMatch(/^[0-9a-f]{16}$/)
    for (let bit = 0; bit < 64; bit += 1) {
      if (bit === OENCHA) continue
      expect(F_ISSET(result.flags, bit)).toBe(F_ISSET(input.flags, bit))
    }
    expect(F_ISSET(result.flags, OENCHA)).toBe(true)
  })
})
