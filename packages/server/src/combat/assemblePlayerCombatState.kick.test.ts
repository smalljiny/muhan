import { describe, it, expect } from 'vitest'
import { assemblePlayerCombatState, toCarry } from './assemblePlayerCombatState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'

/**
 * 차기 대기 슬롯(LT_KICK, `nextKickAt?`)의 재조립 carry — 스펙 D17, 계획 "스펙과 다르게 정한 점" 5.
 * 부재 = 0이고, 부재면 carry에도 키를 만들지 않는다(기존 `toCarry` 결과·리터럴 불변).
 */

const live: LiveCharacter = { character: makeCharacter(), inventory: [] }

describe('nextKickAt carry', () => {
  it('최초 조립 결과에는 nextKickAt 키가 없다(부재 = 0)', () => {
    const state = assemblePlayerCombatState(live, '')
    expect(Object.hasOwn(state, 'nextKickAt')).toBe(false)
    expect(state.nextKickAt ?? 0).toBe(0)
  })

  it('등록 상태의 nextKickAt을 toCarry → 재조립하면 유지한다', () => {
    const registered = { ...assemblePlayerCombatState(live, ''), nextKickAt: 105 }
    const rebuilt = assemblePlayerCombatState(live, '', toCarry(registered))
    expect(rebuilt.nextKickAt).toBe(105)
  })

  it('nextKickAt 없는 상태의 toCarry 결과에는 키가 없다(7개 필드)', () => {
    const carry = toCarry(assemblePlayerCombatState(live, ''))
    expect(Object.keys(carry)).toEqual([
      'hpCurrent',
      'mpCurrent',
      'nextAttackAt',
      'nextCastAt',
      'charmList',
      'charmedPlayers',
      'charmedUntil',
    ])
  })

  it('nextAttackAt 변경이 nextKickAt을 바꾸지 않는다', () => {
    const registered = { ...assemblePlayerCombatState(live, ''), nextKickAt: 105 }
    registered.nextAttackAt = 200
    const rebuilt = assemblePlayerCombatState(live, '', toCarry(registered))
    expect(rebuilt.nextAttackAt).toBe(200)
    expect(rebuilt.nextKickAt).toBe(105)
  })
})
