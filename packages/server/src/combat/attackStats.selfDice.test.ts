import { describe, it, expect } from 'vitest'
import { class_stats } from 'shared'
import { playerSelfDice } from './attackStats.js'
import { F_SET, PUPDMG } from '../world/hexFlags.js'

/**
 * playerSelfDice — 플레이어 자기 주사위(class_stats[class], 잠력격발 PUPDMG면 pdice +5) 추출.
 * 근접 공격 맨손 분기와 맹공 맨손·차기가 공유한다(command5.c:244, command8.c:639·1286, command9.c:236).
 * 기대값은 global.c:37 class_stats 표에서 옮긴 리터럴이다.
 */
function makePlayer(overrides: { class?: number; flags?: string } = {}) {
  return { class: 4, flags: '', ...overrides }
}

describe('playerSelfDice', () => {
  it.each([
    { cls: 1, expected: { ndice: 1, sdice: 6, pdice: 0 } },
    { cls: 2, expected: { ndice: 2, sdice: 3, pdice: 1 } },
    { cls: 4, expected: { ndice: 1, sdice: 5, pdice: 0 } },
    { cls: 8, expected: { ndice: 2, sdice: 2, pdice: 1 } },
    { cls: 9, expected: { ndice: 2, sdice: 4, pdice: 0 } },
  ])('class $cls → class_stats 주사위', ({ cls, expected }) => {
    expect(playerSelfDice(makePlayer({ class: cls }))).toMatchObject(expected)
  })

  it('PUPDMG면 pdice +5', () => {
    const state = makePlayer({ class: 2, flags: F_SET('', PUPDMG) })
    expect(playerSelfDice(state)).toMatchObject({ ndice: 2, sdice: 3, pdice: 6 })
  })

  it('범위 밖 클래스는 class_stats[0]', () => {
    expect(playerSelfDice(makePlayer({ class: 99 }))).toMatchObject({ ndice: 1, sdice: 1, pdice: 1 })
  })

  it('결과는 class_stats 행을 바꾸지 않는다(PUPDMG 뒤에도 원본 행 그대로)', () => {
    playerSelfDice(makePlayer({ class: 2, flags: F_SET('', PUPDMG) }))
    expect(class_stats[2]).toMatchObject({ ndice: 2, sdice: 3, pdice: 1 })
  })
})
