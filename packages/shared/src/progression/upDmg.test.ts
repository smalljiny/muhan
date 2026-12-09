import { describe, it, expect } from 'vitest'
import {
  UP_DMG_EFFECT_SEC,
  UP_DMG_SUCCESS_COOLDOWN_SEC,
  UP_DMG_FAIL_COOLDOWN_SEC,
  UP_DMG_VITAL_BONUS,
  UP_DMG_DICE_BONUS,
  UP_DMG_CHANCE_CAP,
  isUpDmgActive,
} from './upDmg.js'
import { isUpDmgActive as isUpDmgActiveFromBarrel } from '../index.js'

/** 효과 만료 틱 — 활성 경계 판정의 기준점. */
const UNTIL = 1_120

describe('잠력격발 상수 (command9.c up_dmg)', () => {
  it('오라클 값을 고정한다(효과 120초·성공 대기 1200초·실패 대기 240초·hp·mp +100·pdice +5·상한 85)', () => {
    expect(UP_DMG_EFFECT_SEC).toBe(120)
    expect(UP_DMG_SUCCESS_COOLDOWN_SEC).toBe(1200)
    expect(UP_DMG_FAIL_COOLDOWN_SEC).toBe(240)
    expect(UP_DMG_VITAL_BONUS).toBe(100)
    expect(UP_DMG_DICE_BONUS).toBe(5)
    expect(UP_DMG_CHANCE_CAP).toBe(85)
  })
})

describe('isUpDmgActive', () => {
  it('upDmg 키가 없으면 비활성이다', () => {
    expect(isUpDmgActive({}, UNTIL)).toBe(false)
  })

  it('upDmg가 null이면 비활성이다', () => {
    expect(isUpDmgActive({ upDmg: null }, UNTIL)).toBe(false)
  })

  it('until이 null(꺼짐)이면 readyAt과 무관하게 비활성이다', () => {
    expect(isUpDmgActive({ upDmg: { until: null, readyAt: UNTIL + 100 } }, UNTIL)).toBe(false)
  })

  it('now === until까지 활성이다', () => {
    expect(isUpDmgActive({ upDmg: { until: UNTIL, readyAt: UNTIL + 1080 } }, UNTIL)).toBe(true)
  })

  it('now < until이면 활성이다', () => {
    expect(isUpDmgActive({ upDmg: { until: UNTIL, readyAt: UNTIL + 1080 } }, UNTIL - 120)).toBe(
      true,
    )
  })

  it('now === until + 1이면 비활성이다(정리 전 만료값)', () => {
    expect(isUpDmgActive({ upDmg: { until: UNTIL, readyAt: UNTIL + 1080 } }, UNTIL + 1)).toBe(false)
  })

  it('shared 배럴에서 같은 함수를 export한다', () => {
    expect(isUpDmgActiveFromBarrel).toBe(isUpDmgActive)
  })
})
