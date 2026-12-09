import { describe, it, expect } from 'vitest'
import {
  UP_DMG_EFFECT_SEC,
  UP_DMG_SUCCESS_COOLDOWN_SEC,
  UP_DMG_FAIL_COOLDOWN_SEC,
  UP_DMG_VITAL_BONUS,
  UP_DMG_DICE_BONUS,
  UP_DMG_CHANCE_CAP,
  isUpDmgActive,
  releaseUpDmgIfActive,
  upDmgEffectOff,
} from './upDmg.js'
import {
  isUpDmgActive as isUpDmgActiveFromBarrel,
  releaseUpDmgIfActive as releaseUpDmgIfActiveFromBarrel,
  upDmgEffectOff as upDmgEffectOffFromBarrel,
} from '../index.js'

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

describe('upDmgEffectOff', () => {
  it('until만 null로 두고 readyAt을 유지한 새 객체를 돌려준다', () => {
    const upDmg = { until: UNTIL, readyAt: UNTIL + 1080 }
    const off = upDmgEffectOff(upDmg)
    expect(off).toEqual({ until: null, readyAt: UNTIL + 1080 })
    expect(off).not.toBe(upDmg)
    // 입력 불변.
    expect(upDmg).toEqual({ until: UNTIL, readyAt: UNTIL + 1080 })
  })

  it('readyAt만 가진 입력으로 새 대기를 실은 끈 상태를 만든다', () => {
    expect(upDmgEffectOff({ readyAt: 240 })).toEqual({ until: null, readyAt: 240 })
  })

  it('shared 배럴에서 같은 함수를 export한다', () => {
    expect(upDmgEffectOffFromBarrel).toBe(upDmgEffectOff)
  })
})

describe('releaseUpDmgIfActive', () => {
  it('활성이면 until만 null로 푼 새 문서를 돌려준다(readyAt 유지, 다른 필드 유지)', () => {
    const before = { upDmg: { until: UNTIL, readyAt: UNTIL + 1080 }, level: 9 }
    const after = releaseUpDmgIfActive(before, UNTIL)
    expect(after).toEqual({ upDmg: { until: null, readyAt: UNTIL + 1080 }, level: 9 })
    expect(after).not.toBe(before)
    expect(before.upDmg).toEqual({ until: UNTIL, readyAt: UNTIL + 1080 })
  })

  it('정리 전 만료값(now > until)이면 입력을 그대로 돌려준다', () => {
    const before = { upDmg: { until: UNTIL, readyAt: UNTIL + 1080 } }
    expect(releaseUpDmgIfActive(before, UNTIL + 1)).toBe(before)
  })

  it('until이 null이면 입력을 그대로 돌려준다', () => {
    const before = { upDmg: { until: null, readyAt: UNTIL } }
    expect(releaseUpDmgIfActive(before, UNTIL)).toBe(before)
  })

  it('upDmg가 null이거나 키가 없으면 입력을 그대로 돌려준다', () => {
    const nulled = { upDmg: null }
    const absent = {}
    expect(releaseUpDmgIfActive(nulled, UNTIL)).toBe(nulled)
    expect(releaseUpDmgIfActive(absent, UNTIL)).toBe(absent)
  })

  it('shared 배럴에서 같은 함수를 export한다', () => {
    expect(releaseUpDmgIfActiveFromBarrel).toBe(releaseUpDmgIfActive)
  })
})
